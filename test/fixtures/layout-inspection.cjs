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
    <node class="android.widget.Button" clickable="true" text="Confirm" bounds="[40,280][330,390]"/>
    <node class="android.widget.Button" clickable="true" text="Cancel" bounds="[270,300][510,410]"/>
    <node class="android.widget.ScrollView" scrollable="true" bounds="[40,480][600,600]">
      <node class="android.widget.TextView" text="Scroll for more" bounds="[50,570][300,640]"/>
    </node>
    <node class="android.widget.TextView" text="Delivery instructions" clipped="true" bounds="[40,750][180,810]"/>
    <node class="android.widget.ImageView" bounds="[40,900][620,1100]"/>
    <node class="android.widget.TextView" text="Image caption" bounds="[70,990][450,1050]"/>
    <node class="android.widget.ImageButton" resource-id="demo:id/action_menu"
      clickable="true" content-desc="Menu" bounds="[40,1150][100,1210]"/>
    <node class="android.widget.ImageButton" clickable="true" content-desc="" text="" bounds="[140,1120][260,1240]"/>
    <node class="android.widget.ImageButton" clickable="true" bounds="[300,1120][420,1240]"/>
    <node class="android.widget.Button" clickable="true" bounds="[460,1120][580,1240]">
      <node class="android.widget.TextView" text="Help" bounds="[470,1150][570,1210]"/>
    </node>
    <node class="android.widget.ImageView" bounds="[610,1140][690,1220]"/>
  </node>
</hierarchy>`

function order(locale) {
  const zh = locale === 'zh'
  const app = 'package="org.example.store"'
  return `<hierarchy rotation="0">
    <node class="android.widget.FrameLayout" ${app} bounds="[0,0][720,1280]">
      <node class="android.widget.Button" ${app} resource-id="org.example.store:id/place_order"
        clickable="true" text="${zh ? '提交订单' : 'Place your order'}" clipped="${!zh}"
        bounds="${zh ? '[40,100][220,200]' : '[60,100][240,200]'}"/>
      <node class="android.widget.LinearLayout" ${app} bounds="[40,300][600,400]">
        <node class="android.widget.TextView" ${app} resource-id="org.example.store:id/instructions"
          text="${zh ? '请核实收货地址和配送时间，&#10;提交订单后无法再修改。' : 'Verify the delivery details.'}"
          lineCount="${zh ? 2 : 1}" bounds="${zh ? '[60,310][580,440]' : '[60,310][580,390]'}"/>
      </node>
      <node class="android.widget.TextView" ${app} resource-id="org.example.store:id/title"
        text="${zh ? '订单' : 'Order summary'}" bounds="[40,20][600,80]"/>
      <node class="android.widget.TextView" ${app} text="${zh ? '暂无优惠' : 'No discounts'}"
        bounds="${zh ? '[40,500][440,580]' : '[90,500][490,580]'}"/>
      <node class="android.widget.TextView" ${app} resource-id="org.example.store:id/delivery"
        text="${zh ? '免运费' : 'Free shipping'}" bounds="[230,100][600,200]"/>
    </node>
  </hierarchy>`
}

const theme = `<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" bounds="[0,0][720,1280]" backgroundColor="#303030">
    <node class="android.widget.TextView" text="Theme preview" textColor="#eeeeee" bounds="[80,80][640,150]"/>
    <node class="android.widget.TextView" text="H" textColor="#888888" bounds="[100,240][260,400]"/>
    <node class="android.widget.TextView" text="Sample heading" textColor="#888888" bounds="[100,430][600,490]"/>
    <node class="android.widget.TextView" text="Gradient" textColor="#eeeeee" bounds="[80,620][640,680]"/>
    <node class="android.widget.ImageView" resource-id="demo:id/gradient" bounds="[80,700][640,1060]"/>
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
    if (node.hasAttribute('backgroundColor')) {
      ctx.fillStyle = node.getAttribute('backgroundColor')
      ctx.fillRect(x, y, w, h)
    }
    if (node.getAttribute('resource-id') === 'demo:id/gradient') {
      const tint = ctx.createLinearGradient(x, y, right, y)
      tint.addColorStop(0, '#495b9e')
      tint.addColorStop(0.45, '#10162a')
      tint.addColorStop(0.55, '#dbeeff')
      tint.addColorStop(1, '#719ac8')
      ctx.fillStyle = tint
      ctx.fillRect(x, y, w, h)
    } else if (node.getAttribute('class') === 'android.widget.ImageView') {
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
    if (node.getAttribute('clipped') === 'true' || node.hasAttribute('scrollable')) {
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
    }
    if (node.getAttribute('class') === 'android.widget.ImageButton') {
      ctx.fillStyle = '#fff'
      ctx.font = 'bold ' + w / 2 + 'px sans-serif'
      ctx.textAlign = 'center'
      const icon = node.getAttribute('content-desc') === 'Menu' ? '☰' : node.hasAttribute('text') ? '+' : '−'
      ctx.fillText(icon, x + w / 2, y + h / 2)
    } else if (text === 'H') {
      // Fixed stems keep the sampled glyph independent of installed fonts.
      ctx.fillStyle = node.getAttribute('textColor')
      ctx.fillRect(x, y, w / 4, h)
      ctx.fillRect(x + 3 * w / 4, y, w / 4, h)
      ctx.fillRect(x, y + 3 * h / 8, w, h / 4)
    } else if (text) {
      const label = button || node.parentElement.getAttribute('clickable') === 'true'
      ctx.fillStyle = node.getAttribute('textColor') || (label ? '#fff' : '#1a2741')
      ctx.font = label ? 'bold 30px sans-serif' : '28px sans-serif'
      ctx.textAlign = label ? 'center' : 'left'
      const lines = text.split('\n')
      lines.forEach((line, i) => ctx.fillText(line, label ? x + w / 2 : x,
        y + h / 2 + (i - (lines.length - 1) / 2) * 42))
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
  const pages = [xml, xml, xml, order('zh'), order('en'), theme]
  const images = new Map()
  let reads = 0
  const source = () => pages[Math.floor(reads / 2)]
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
      const page = source()
      assert.ok(page, 'unexpected layout capture')
      if (!images.has(page)) images.set(page, await event.sender.executeJavaScriptInIsolatedWorld(1001, [{
        code: '(' + screenshots + ')(' + JSON.stringify(page) + ')',
      }]))
      // The third capture changes between the hierarchy and verification reads.
      const changed = ++reads === 6
      audit.commands.push([changed ? 'changed' : 'screen', key])
      return images.get(page)[Number(changed)]
    },
    'android:dumpWindowHierarchy'(_, key) {
      assert.equal(key, pixel)
      audit.commands.push(['hierarchy', key])
      return source()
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
  const access = dialog.locator('[data-inspect-access]')
  const density = dialog.locator('[data-inspect-density]')
  const basis = dialog.locator('[data-inspect-basis]')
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

  await act(enter)
  await act(access)
  assert.equal(await access.innerText(), 'Touch targets and names')
  assert.equal(await basis.getAttribute('data-inspect-basis'), 'unknown')
  assert.match(await basis.innerText(), /48 × 48 dp/)
  // Two buttons, three icons and the enclosing Help control. The nested
  // label and decorative images are not separate touch targets.
  assert.equal(await row('unknownSize').count(), 6)
  assert.equal(await row('small').count(), 0)
  await capture('layout-access-unknown-en')
  await act(density, 'fill', '0')
  assert.equal(await density.getAttribute('aria-invalid'), 'true')
  assert.match(await dialog.getByRole('alert').innerText(), /40 to 1600/)
  assert.equal(await row('unknownSize').count(), 6)
  await act(density, 'fill', '320')
  assert.equal(await basis.getAttribute('data-inspect-basis'), 'manual')
  assert.equal(await row('unknownSize').count(), 0)
  const findings = await labels()
  assert.equal(findings.length, 3)
  await act(show('unknownName'))
  assert.deepEqual(await region(), [300, 1120, 120, 120])
  await act(decision('missingName'), 'selectOption', 'exception')
  assert.deepEqual(await region(), [140, 1120, 120, 120])
  await act(decision('small'), 'selectOption', 'reviewed')
  const menu = await region()
  assert.deepEqual(menu, [40, 1150, 60, 60])
  assert.match(await dialog.locator('figcaption').innerText(), /30\.00 × 30\.00 dp/)
  assert.deepEqual(await labels(), findings)
  assert.equal(await dialog.getByRole('status').innerText(), 'Reviewed 2 of 3')
  await capture('layout-access-reviewed-en', { menu })
  await dismiss()
  await act(enter)
  assert.equal(await access.getAttribute('aria-pressed'), 'true')
  assert.equal(await density.inputValue(), '320')
  assert.equal(await decision('small').inputValue(), 'reviewed')
  assert.equal(await decision('missingName').inputValue(), 'exception')
  assert.equal(await decision('unknownName').inputValue(), 'pending')
  assert.deepEqual(await region(), menu)
  await act(dialog.locator('[data-inspect-locate]'))
  await dialog.waitFor({ state: 'detached' })
  await layout.getByRole('tree').locator('[aria-selected="true"]').filter({ hasText: 'action_menu' }).waitFor()
  await capture('layout-access-located-en')

  await language('zh-CN', 'dark')
  await act(enter)
  assert.equal(await access.innerText(), '触点与名称')
  assert.match(await show('small').innerText(), /触点可能过小/)
  assert.match(await show('missingName').innerText(), /可能缺少名称/)
  assert.match(await show('unknownName').innerText(), /名称无法确定/)
  await act(show('missingName'))
  await capture('layout-access-zh')
  await act(density, 'fill', '160')
  assert.equal(await row('small').count(), 0)
  assert.equal(await row('unknownSize').count(), 0)
  assert.equal(await decision('missingName').inputValue(), 'pending')
  await act(density, 'fill', '320')
  assert.equal(await decision('small').inputValue(), 'pending')
  await act(dialog.locator('[data-inspect-geometry]'))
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
  await act(access)
  assert.equal(await density.inputValue(), '')
  assert.equal(await row('unknownSize').count(), 6)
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
    /order_description|Long address|data:image|rather long description|action_menu/)
  await capture('layout-changed-zh', { externalRequests })

  await compareLanguages({ layout, dialog, refresh, enter, act, dismiss, language, capture })
  const final = await audit()
  assert.deepEqual(final.commands.slice(commands.length), [
    ['screen', pixel], ['hierarchy', pixel], ['screen', pixel],
    ['screen', pixel], ['hierarchy', pixel], ['screen', pixel],
  ])
  assert.equal(final.externalRequests, 0)
  assert.doesNotMatch(JSON.stringify([await disk('main'), await disk('settings')]),
    /org\.example\.store|Place your order|提交订单|data:image/)

  await sampleContrast({ page, dialog, refresh, enter, act, dismiss, language, capture })
  const contrast = await audit()
  assert.deepEqual(contrast.commands.slice(final.commands.length),
    [['screen', pixel], ['hierarchy', pixel], ['screen', pixel]])
  assert.equal(contrast.externalRequests, 0)
  assert.doesNotMatch(JSON.stringify([await disk('main'), await disk('settings')]),
    /Theme preview|demo:id\/gradient|#CCCCCC|data:image/i)
}

async function compareLanguages({ layout, dialog, refresh, enter, act, dismiss, language, capture }) {
  const localization = dialog.locator('[data-inspect-localization]')
  const pin = dialog.locator('[data-local-pin="zh"]')
  const first = dialog.locator('[data-local-first]')
  const second = dialog.locator('[data-local-second]')
  const result = dialog.locator('[data-local-result]')
  const review = dialog.locator('[data-local-decision]')
  const changes = () => result.locator('[data-local-change]').evaluateAll(elements =>
    elements.map(el => el.dataset.localChange).sort())
  const regions = () => dialog.locator('[data-local-region]').evaluateAll(elements =>
    elements.map(el => ['x', 'y', 'width', 'height'].map(name => Number(el.getAttribute(name)))))
  await act(refresh)
  await act(enter)
  await act(localization)
  await act(pin)
  await dismiss()
  await act(refresh)
  await act(enter)
  assert.equal(await localization.getAttribute('aria-pressed'), 'true')
  assert.equal(await localization.innerText(), '中英文对照')
  assert.equal(await result.count(), 0)
  await act(dialog.locator('[data-local-confirm]'))
  assert.equal(await first.inputValue(), '0')
  assert.equal(await second.inputValue(), '0')
  assert.ok(await dialog.locator('svg image').evaluateAll(images =>
    images.length === 2 && images[0].href.baseVal !== images[1].href.baseVal))
  const buttonChanges = ['overlap', 'position', 'truncation']
  assert.deepEqual(await changes(), buttonChanges)
  assert.deepEqual(await regions(), [[40, 100, 180, 100], [60, 100, 180, 100]])
  await act(review, 'selectOption', 'reviewed')
  assert.deepEqual(await changes(), buttonChanges)
  await act(first, 'selectOption', '1')
  assert.equal(await second.inputValue(), '1')
  assert.deepEqual(await regions(), [[60, 310, 520, 130], [60, 310, 520, 80]])
  const instructions = await changes()
  assert.deepEqual(instructions, ['overflow', 'position', 'wrap'])
  assert.match(await result.innerText(), /唯一标识配对/)
  assert.equal(await review.inputValue(), 'pending')
  await capture('layout-local-zh', { instructions })
  await dismiss()

  await language('en-US', 'light')
  await act(enter)
  assert.equal(await localization.innerText(), 'Chinese and English')
  assert.equal(await first.inputValue(), '1')
  // A longer translation inside unchanged bounds is not a clipping signal.
  await act(first, 'selectOption', '2')
  assert.equal(await second.inputValue(), '2')
  assert.deepEqual(await changes(), [])
  assert.match(await result.innerText(), /No change in the available layout signals/)
  assert.deepEqual(await regions(), [[40, 20, 560, 60], [40, 20, 560, 60]])
  // Without a stable ID, selecting a candidate still requires explicit
  // confirmation before it can be reviewed or located.
  await act(first, 'selectOption', '3')
  const match = dialog.locator('[data-local-match]')
  assert.equal(await second.inputValue(), '-1')
  assert.ok(await match.isDisabled())
  assert.ok(await second.locator('option[value="0"]').isDisabled())
  await act(second, 'selectOption', '3')
  assert.equal(await review.count(), 0)
  assert.deepEqual(await changes(), [])
  assert.equal(await dialog.locator('[data-inspect-locate]').count(), 0)
  await act(match)
  assert.deepEqual(await changes(), ['position'])
  assert.match(await result.innerText(), /Matched by hand/)
  assert.deepEqual(await regions(), [[40, 500, 400, 80], [90, 500, 400, 80]])
  await act(review, 'selectOption', 'ignored')
  assert.deepEqual(await changes(), ['position'])
  await act(first, 'selectOption', '0')
  assert.equal(await review.inputValue(), 'reviewed')
  assert.deepEqual(await changes(), buttonChanges)
  await capture('layout-local-en', { buttonChanges })
  await act(dialog.locator('[data-inspect-locate]'))
  await dialog.waitFor({ state: 'detached' })
  await layout.getByRole('tree').locator('[aria-selected="true"]').filter({ hasText: 'place_order' }).waitFor()
  await act(enter)
  await act(first, 'selectOption', '3')
  assert.equal(await review.inputValue(), 'ignored')
  await act(dialog.locator('[data-local-clear]'))
  await pin.waitFor()
  assert.equal(await result.count(), 0)
  await dismiss()
}

async function sampleContrast({ page, dialog, refresh, enter, act, dismiss, language, capture }) {
  const tab = dialog.locator('[data-inspect-contrast]')
  const image = dialog.locator('svg[data-contrast-image]')
  const source = side => dialog.locator('[data-contrast-source="' + side + '"]')
  const x = dialog.locator('[data-contrast-x]')
  const y = dialog.locator('[data-contrast-y]')
  const fg = dialog.locator('[data-contrast-color="fg"]')
  const bg = dialog.locator('[data-contrast-color="bg"]')
  const ratio = dialog.locator('[data-contrast-ratio]')
  const adjusted = dialog.locator('[data-contrast-adjusted]')
  const uncertain = dialog.locator('[data-contrast-uncertain]')
  const complex = dialog.locator('[data-contrast-complex]')
  const review = dialog.locator('[data-contrast-decision]')
  async function pick(side, px, py) {
    await act(source(side))
    const { width, height } = await image.boundingBox()
    const scale = Math.min(width / 720, height / 1280)
    const position = {
      x: (width - 720 * scale) / 2 + (px + 0.5) * scale,
      y: (height - 1280 * scale) / 2 + (py + 0.5) * scale,
    }
    await image.click({ position })
    assert.ok(await image.evaluate(el => document.activeElement === el))
    const point = [Number(await x.inputValue()), Number(await y.inputValue())]
    // Playwright rounds the click to a CSS pixel. Arrow keys, in contrast,
    // must move by exactly one pixel of the full-size capture.
    assert.ok(Math.abs(point[0] - px) * scale <= 1.5)
    assert.ok(Math.abs(point[1] - py) * scale <= 1.5)
    await page.keyboard.press('ArrowRight')
    assert.equal(Number(await x.inputValue()), point[0] + 1)
    assert.equal(Number(await y.inputValue()), point[1])
    await act(x, 'fill', String(px))
    await act(y, 'fill', String(py))
    return point
  }
  await act(refresh)
  await act(enter)
  await act(tab)
  assert.equal(await tab.innerText(), 'Text contrast')
  const textPoint = await pick('fg', 120, 320)
  const backgroundPoint = await pick('bg', 520, 320)
  assert.match(await dialog.locator('[data-contrast-estimate="fg"]').innerText(), /#888888/)
  assert.match(await dialog.locator('[data-contrast-estimate="bg"]').innerText(), /#303030/)
  assert.match(await ratio.innerText(), /3\.72:1/)
  assert.match(await dialog.innerText(), /4\.5:1/)
  assert.equal(await uncertain.count(), 0)
  await act(source('fg'))
  // The stem starts at x=100. Only x=101 includes the dark pixel at x=99
  // within the 5 × 5 patch. Both centers remain the same gray.
  await act(x, 'fill', '101')
  assert.match(await uncertain.innerText(), /5 × 5/)
  assert.match(await ratio.innerText(), /3\.72:1/)
  await act(x, 'fill', '102')
  assert.equal(await uncertain.count(), 0)
  await act(x, 'fill', '120')
  // Chromium must not turn a pasted alpha color into an opaque correction.
  await act(fg, 'fill', '#CCCCCC00')
  assert.equal(await fg.inputValue(), '#CCCCCC00')
  assert.equal(await fg.getAttribute('aria-invalid'), 'true')
  assert.equal(await adjusted.count(), 0)
  assert.ok(await review.isDisabled())
  assert.match(await ratio.innerText(), /3\.72:1/)
  await act(fg, 'fill', '#CCCCCC')
  assert.match(await adjusted.innerText(), /8\.22:1/)
  assert.match(await ratio.innerText(), /3\.72:1/)
  await act(complex, 'check')
  assert.match(await dialog.innerText(), /Marked for manual inspection/)
  await act(review, 'selectOption', 'reviewed')
  await capture('layout-contrast-en', { textPoint, backgroundPoint })
  await dismiss()

  await language('zh-CN', 'dark')
  await act(enter)
  assert.equal(await tab.innerText(), '文字对比度')
  assert.equal(await review.inputValue(), 'reviewed')
  assert.ok(await complex.isChecked())
  assert.equal(await fg.inputValue(), '#CCCCCC')
  assert.match(await adjusted.innerText(), /8\.22:1/)
  await act(complex)
  await act(source('bg'))
  await act(x, 'fill', '360')
  await act(y, 'fill', '880')
  assert.equal(await review.inputValue(), 'pending')
  assert.match(await uncertain.innerText(), /不确定.*5 × 5/)
  const original = await ratio.innerText()
  await act(bg, 'fill', '#303030')
  await act(review, 'selectOption', 'ignored')
  assert.equal(await ratio.innerText(), original)
  assert.match(await adjusted.innerText(), /8\.22:1/)
  assert.match(await uncertain.innerText(), /不确定/)
  await capture('layout-contrast-zh', { original })
  await act(y, 'fill', '881')
  assert.equal(await review.inputValue(), 'pending')
  assert.equal(await bg.inputValue(), '')
  assert.equal(await fg.inputValue(), '#CCCCCC')
  await dismiss()
}

module.exports = { simulate, drive }
