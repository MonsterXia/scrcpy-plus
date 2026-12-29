// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const pixel = 'android:pixel'
const xml = `<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" bounds="[0,0][720,1280]">
    <node class="android.widget.TextView" text="Long address…" bounds="[40,40][320,100]"/>
    <node class="android.widget.LinearLayout" bounds="[40,150][420,220]">
      <node class="android.widget.TextView" resource-id="demo:id/order_description"
        text="A rather long description for this order" bounds="[60,160][590,210]"/>
    </node>
    <node class="android.widget.Button" clickable="true" text="Confirm" bounds="[40,300][330,390]"/>
    <node class="android.widget.Button" clickable="true" text="Cancel" bounds="[270,300][510,390]"/>
    <node class="android.widget.ScrollView" scrollable="true" bounds="[40,480][600,600]">
      <node class="android.widget.TextView" text="Scroll for more" bounds="[50,570][300,640]"/>
    </node>
    <node class="android.widget.TextView" text="Delivery instructions" clipped="true" bounds="[40,750][180,810]"/>
    <node class="android.widget.ImageView" bounds="[40,900][620,1100]"/>
    <node class="android.widget.TextView" text="Image caption" bounds="[70,990][450,1050]"/>
  </node>
</hierarchy>`

// Draw the same XML into a detached canvas in an isolated world. No host pixels.
function screenshots(source) {
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 1280
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#f1f5f9'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textBaseline = 'middle'
  function draw(node) {
    const [x, y, right, bottom] = node.getAttribute('bounds').match(/\d+/g).map(Number)
    const w = right - x, h = bottom - y
    const text = node.getAttribute('text')
    const button = node.getAttribute('clickable') === 'true'
    ctx.save()
    if (node.getAttribute('class') === 'android.widget.ImageView') {
      const tint = ctx.createLinearGradient(x, y, right, bottom)
      tint.addColorStop(0, '#c5ddef')
      tint.addColorStop(1, '#a0d3c6')
      ctx.fillStyle = tint
      ctx.fillRect(x, y, w, h)
    }
    if (button || node.getAttribute('class') === 'android.widget.LinearLayout' || node.hasAttribute('scrollable')) {
      ctx.fillStyle = button ? (text === 'Confirm' ? '#215cc6' : '#46536b') : '#ffffff'
      ctx.fillRect(x, y, w, h)
    }
    if (node.hasAttribute('clipped') || node.hasAttribute('scrollable')) {
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
    }
    if (text) {
      ctx.fillStyle = button ? '#fff' : '#1a2741'
      ctx.font = button ? 'bold 30px sans-serif' : '28px sans-serif'
      ctx.textAlign = button ? 'center' : 'left'
      ctx.fillText(text, button ? x + w / 2 : x, y + h / 2)
    }
    for (const child of node.children) draw(child)
    ctx.restore()
  }
  draw(doc.documentElement.firstElementChild)
  const png = () => canvas.toDataURL().split(',')[1]
  const stable = png()
  ctx.fillStyle = '#46536b'
  ctx.fillRect(0, 0, canvas.width, 120)
  return [stable, png()]
}

function simulate(audit) {
  let images
  let reads = 0
  audit.externalRequests = 0
  return {
    'android:selectTools'(event, key) {
      assert.ok(key === null || key === pixel)
      if (!key) return
      // Block and count Chromium network requests without retaining their contents.
      event.sender.session.webRequest.onBeforeRequest(({ url }, done) => {
        const cancel = /^(?:https?|wss?):/i.test(url)
        if (cancel) audit.externalRequests++
        done({ cancel })
      })
      return 1
    },
    async 'android:screencap'(event, key) {
      assert.equal(key, pixel)
      images ??= await event.sender.executeJavaScriptInIsolatedWorld(1001, [{
        code: '(' + screenshots + ')(' + JSON.stringify(xml) + ')',
      }])
      // The third capture changes between the hierarchy and verification reads.
      const changed = ++reads === 6
      audit.commands.push([changed ? 'changed' : 'screen', key])
      return images[Number(changed)]
    },
    'android:dumpWindowHierarchy'(_, key) {
      assert.equal(key, pixel)
      audit.commands.push(['hierarchy', key])
      return xml
    },
  }
}

async function drive({ page, act, capture, audit, disk, waitFor }) {
  const layout = page.locator('#panel-layout[aria-hidden="false"] [data-layout]')
  const enter = layout.locator('[data-layout-inspect]')
  const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-inspection]') })
  const row = kind => dialog.locator('[data-inspect-kind="' + kind + '"]')
  const show = kind => row(kind).locator('[data-inspect-show]')
  const decision = kind => row(kind).locator('[data-inspect-decision]')
  const refresh = layout.getByRole('button', { name: /^(Refresh|刷新)$/ })
  const labels = () => dialog.locator('[data-inspect-show]').allTextContents()
  const region = () => dialog.locator('[data-inspect-region]').evaluate(el =>
    ['x', 'y', 'width', 'height'].map(name => Number(el.getAttribute(name))))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  async function language(locale, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="layout"]'))
    await layout.locator('[data-layout-inspect]:enabled').waitFor()
  }
  async function dismiss() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await waitFor(() => enter.evaluate(el => document.activeElement === el), 'layout inspection focus restored')
  }
  await language('en-US', 'light')
  await layout.locator('canvas[width="720"][height="1280"]').waitFor()
  await act(enter)
  await dialog.waitFor()
  assert.equal(await dialog.getByRole('heading').innerText(), 'Check layout')
  const preview = await dialog.locator('[data-inspection] svg image').evaluate(async el => {
    const image = new Image()
    image.src = el.href.baseVal
    await image.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, -50, -310)
    return [image.width, image.height, ...ctx.getImageData(0, 0, 1, 1).data]
  })
  assert.deepEqual(preview, [720, 1280, 0x21, 0x5c, 0xc6, 255])
  await page.keyboard.press('Tab')
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
  for (const kind of ['overflow', 'overlap', 'ellipsis', 'scroll', 'truncated', 'layer'])
    assert.equal(await decision(kind).inputValue(), 'pending')
  const initial = await labels()
  await act(show('ellipsis'))
  assert.deepEqual(await region(), [40, 40, 280, 60])
  await act(show('overflow'))
  assert.equal(await show('overflow').getAttribute('aria-pressed'), 'true')
  const overflow = await region()
  assert.deepEqual(overflow, [60, 160, 530, 50])
  await act(decision('overflow'), 'selectOption', 'confirmed')
  await act(decision('overlap'), 'selectOption', 'ignored')
  assert.deepEqual(await labels(), initial)
  assert.equal(await show('overlap').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await region(), [270, 300, 60, 90])
  assert.equal(await dialog.getByRole('status').innerText(), 'Reviewed 2 of 6')
  await capture('layout-inspect-en', { overflow, overlap: await region() })
  await dismiss()
  await act(enter)
  assert.equal(await decision('overflow').inputValue(), 'confirmed')
  assert.equal(await decision('overlap').inputValue(), 'ignored')
  await act(show('overflow'))
  await act(dialog.locator('[data-inspect-locate]'))
  await dialog.waitFor({ state: 'detached' })
  await layout.getByRole('tree').locator('[aria-selected="true"]').filter({ hasText: 'order_description' }).waitFor()
  await capture('layout-located-en')

  await language('zh-CN', 'dark')
  await act(enter)
  assert.match(await show('overflow').innerText(), /文字可能越界/)
  assert.equal(await decision('overflow').inputValue(), 'confirmed')
  assert.equal(await decision('overlap').inputValue(), 'ignored')
  await act(show('overflow'))
  await capture('layout-inspect-zh')
  await dismiss()
  assert.deepEqual((await audit()).commands, [['screen', pixel], ['hierarchy', pixel], ['screen', pixel]])
  await act(refresh)
  await act(enter)
  assert.equal(await decision('overflow').inputValue(), 'pending')
  assert.equal(await decision('overlap').inputValue(), 'pending')
  await dismiss()
  await act(refresh)
  await layout.getByRole('alert').filter({ hasText: '采集期间屏幕发生变化' }).waitFor()
  assert.ok(await enter.isDisabled())
  const { commands, externalRequests } = await audit()
  assert.deepEqual(commands.map(([op]) => op), [
    'screen', 'hierarchy', 'screen', 'screen', 'hierarchy', 'screen', 'screen', 'hierarchy', 'changed',
  ])
  assert.equal(externalRequests, 0)
  assert.doesNotMatch(JSON.stringify([await disk('main'), await disk('settings')]),
    /order_description|Long address|data:image|rather long description/)
  await capture('layout-changed-zh', { externalRequests })
}

module.exports = { simulate, drive }
