// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { check } from './config.mjs'
import { until } from './observations.mjs'
import { withCleanup } from './result.mjs'

export function separate(windows, count) {
  return windows.length === count && windows.every((w, i) =>
    !w.merged && w.visible && w.width > 100 && w.height > 100 &&
    (i === 0 || windows[i - 1].x + windows[i - 1].width <= w.x))
}

export class Desktop {
  constructor({ app, page, client }) {
    this.app = app
    this.page = page
    this.cli = client.cli
  }

  async go(name) {
    await this.page.locator('[data-navigation="' + name + '"]').click()
    const pane = this.page.locator('#panel-' + name + '[aria-hidden="false"]')
    await pane.waitFor()
    return pane
  }

  async remember() {
    const panel = this.page.locator('[aria-current="page"][aria-controls^="panel-"]')
    this.panel = (await panel.getAttribute('aria-controls')).slice('panel-'.length)
    const overview = await this.go('overview')
    this.previous = await overview.locator('#workspace-device').inputValue()
  }

  async restore() {
    if (!this.panel) return
    await this.page.keyboard.press('Escape')
    if (this.previous) {
      const pane = await this.go('overview')
      const picker = pane.locator('#workspace-device')
      if (await picker.inputValue() !== this.previous) await picker.selectOption(this.previous)
      // Changing the selection starts a device read. Wait for the refreshed
      // controls before quitting Electron so USB I/O can finish and close.
      await pane.locator('[data-action="refresh"]:enabled').waitFor({ timeout: 30000 })
      await pane.locator('section[aria-busy="false"] [data-overview-field="ohosVersion"]')
        .waitFor({ timeout: 30000 })
      check(await picker.inputValue() === this.previous, 'Device selection was not restored')
    }
    if (this.panel === 'settings') await this.page.locator('aside [data-action="settings"]').click()
    else await this.go(this.panel)
  }

  async overview(phone) {
    const pane = await this.go('overview')
    const picker = pane.locator('#workspace-device')
    await picker.waitFor()
    check(!(await pane.locator('[data-action=confirm-overview-device]').count()), 'Unconfirmed fallback device')
    if (await picker.inputValue() !== phone.device) await picker.selectOption(phone.device)
    const platform = phone.platform === 'android' ? /Android/i : /Harmony/i
    await pane.locator('[data-overview-field=ohosVersion]').filter({ hasText: platform })
      .waitFor({ timeout: 30000 })
    check(await picker.inputValue() === phone.device, 'Wrong overview target')
    if (phone.platform === 'android') {
      const hint = await pane.locator('p').filter({ hasText: /Android.*WebView/i }).innerText()
      check(/应用.*文件.*截图.*Shell.*Logcat.*进程.*布局.*WebView|apps.*files.*screenshots.*shell.*Logcat.*processes.*layout.*WebView/i.test(hint)
        && !/仅支持鸿蒙|HarmonyOS only/i.test(hint), 'Incorrect Android capabilities')
    }
    return pane
  }

  async remote(phone) {
    const panel = await this.overview(phone)
    const dialog = this.page.getByRole('dialog')
    await panel.locator('.icon-remote-controller').click()
    await dialog.waitFor()
    const read = async () => {
      const ui = await phone.layout()
      const trace = ui.label(/^Trace [0-9 ]+$/)
      check(ui.label(/^Focus ON$/) && trace, 'Harmony key recorder not focused')
      return trace === 'Trace 0' ? Array(8).fill(0) : trace.split(' ').slice(1).map(Number)
    }
    try {
      const expected = await read()
      check(expected.length === 8, 'Wrong key recorder shape')
      for (const [code, index] of [[2012, 3], [2014, 5], [2016, 7], [2015, 6], [2013, 4]]) {
        const button = dialog.locator('[data-keycode="' + code + '"]')
        await button.scrollIntoViewIfNeeded()
        check(await button.evaluate(el => {
          const rect = el.getBoundingClientRect()
          return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            ?.closest('button') === el
        }), 'Overlapping remote buttons')
        await phone.foreground()
        check(await panel.locator('#workspace-device').inputValue() === phone.device, 'Remote target changed')
        await button.click()
        expected[index]++
        await delay(550)
        check(String(await read()) === String(expected), 'Unexpected Harmony key event')
      }
    } finally {
      await this.page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
  }

  async uninstallHarmony(phone) {
    await this.overview(phone)
    const pane = await this.go('application')
    const filter = pane.getByRole('searchbox')
    const prior = await filter.inputValue()
    try {
      await filter.fill(phone.bundle)
      const item = pane.locator('[data-application-item="' + phone.bundle + '"]')
      await item.waitFor({ timeout: 30000 })
      check(await item.count() === 1, 'Missing unique application row')
      await phone.appAction('uninstall', 'tool')
      await item.waitFor({ state: 'detached' })
      await delay(3500)
      check(await pane.isVisible() && await filter.inputValue() === phone.bundle &&
        !(await item.count()), 'Stale application row after MCP uninstall')
    } finally {
      await filter.fill(prior)
    }
  }

  async checkJpeg() {
    const mirrors = this.app.context().pages().filter(page => page.url().includes('page=screencast'))
    check(mirrors.length === 1, 'Expected one Harmony mirror')
    const [page] = mirrors
    const toggle = page.locator('[aria-controls="screencast-tools"]')
    const panel = page.locator('#screencast-tools')
    // The status is only sampled while the toolbar is expanded. A collapsed
    // toolbar can still contain the codec from the preceding capture.
    const open = await toggle.getAttribute('aria-expanded') === 'true'
    try {
      if (!open) await toggle.click()
      await panel.hover()
      const status = panel.locator('[data-capture-status]')
      await status.filter({ hasText: /\d+\.\d+\s*FPS/ }).waitFor({ state: 'attached', timeout: 5000 })
      check(await status.locator('span:first-child').textContent() === 'JPEG',
        'Replug check requires the Harmony JPEG path')
    } finally {
      if (!open && await toggle.getAttribute('aria-expanded') === 'true') {
        await toggle.click()
        await page.locator('#screencast-tools[aria-hidden="true"]').waitFor({ state: 'attached' })
      }
    }
  }

  async layouts(phones) {
    let attempted = false
    const arrange = async layout => {
      const sessions = (await this.cli('sessions.list')).filter(s => s.state !== 'stopped')
      const leases = await this.cli('sessions.leases')
      for (const { platform, device, lease } of phones) {
        const current = sessions.find(s => s.sessionId === lease?.sessionId && s.deviceKey === device)
        const reason = current?.state === 'disconnected' ? 'disconnected' : 'not running'
        check(current?.state === 'running', platform + ' mirror ' + reason + ' before layout change')
        check(leases.some(l => l.leaseId === lease.leaseId && l.deviceKey === device &&
          l.sessionId === current.sessionId), platform + ' mirror lease missing before layout change')
      }
      check(sessions.length === phones.length, 'Unexpected additional mirror before layout change')
      attempted = true
      check((await this.cli('mirrors.arrange', { layout })).layout === layout, 'Layout change rejected')
    }
    const mode = async () => (await this.cli('mirrors.layout')).layout
    const original = await mode()
    await withCleanup(async () => {
      for (const origin of ['independent', 'merged']) {
        await arrange(origin)
        await until(async () => (await mode()) === origin, 'starting layout')
        await arrange('side-by-side')
        check((await mode()) === 'side-by-side', 'Incorrect initial layout')
        await delay(1100)
        check((await mode()) === 'side-by-side', 'Layout status drifted')
        const windows = await this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
          .filter(w => w.mirrorView).map(w => ({
            merged: !!w.mirrorHost, visible: w.isVisible(), ...w.getBounds(),
          })).sort((a, b) => a.x - b.x))
        check(separate(windows, phones.length), 'Missing or overlapping mirror windows')
        for (const phone of phones) await phone.frame()
      }
    }, async () => {
      if (attempted && await mode() !== original) await arrange(original)
    })
  }
}
