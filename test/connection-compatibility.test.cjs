// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')

function records(locale) {
  const catalog = require('../src/common/langs/' + locale + '.json')
  return load('src/renderer/main/components/help/compatibilityRecords.ts', {
    'common/util': { t(key) { assert.ok(catalog[key], key); return catalog[key] } },
  })
}

function checkLink(from, link) {
  const [relative, hash] = link.split('#')
  const content = fs.readFileSync(relative ? path.resolve(path.dirname(from), relative) : from, 'utf8')
  if (!hash) return
  const headings = [...content.matchAll(/^#{1,6} (.+)$/gm)]
    .map(match => match[1].trim().toLowerCase().replace(/[（）]/g, '').replaceAll(' ', '-'))
  assert.ok(headings.includes(hash), link)
}

test('both user guides lead to the platform examples and the maintenance instructions link to actual files', () => {
  for (const guide of ['docs/user-guide.md', 'docs/user-guide-1.0.5.md']) {
    const page = fs.readFileSync(guide, 'utf8')
    for (const section of ['windows', 'macos']) {
      const link = 'scrcpy-plus/compatibility.md#' + section
      assert.ok(page.includes('(' + link + ')'))
      checkLink(guide, link)
    }
  }
  const file = 'docs/scrcpy-plus/compatibility.md'
  const links = [...fs.readFileSync(file, 'utf8').matchAll(/\]\(([^)]+)\)/g)]
  assert.ok(links.length >= 12)
  for (const [, link] of links) checkLink(file, link)
})

for (const locale of ['en-US', 'zh-CN']) {
  const { compatibilityRecords, compatibleRows } = records(locale)
  test(locale + ' · every compatibility record has a date, build and pinned repository evidence', () => {
    const rows = compatibilityRecords()
    for (const row of rows) {
      assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/)
      assert.match(row.version, /[a-f0-9]{8}/)
      assert.match(row.url, /^https:\/\/github\.com\/MonsterXia\/scrcpy-plus\/blob\/[a-f0-9]{40}\/docs\//)
      assert.equal(row.url.split('/docs/').at(-1), row.source)
      checkLink('docs/index.md', row.source)
      assert.match(row.finding, locale === 'zh-CN' ? /\p{Script=Han}/u : /^[^\p{Script=Han}]+$/u)
    }
    for (const desktop of ['windows', 'macos']) {
      for (const system of ['android', 'harmony', 'ios'])
        assert.ok(compatibleRows({ desktop, system, connection: 'usb', feature: 'control' }).length)
      const wda = compatibleRows({ desktop, system: 'ios', feature: 'runner' })
      assert.ok(wda.some(row => row.state === 'limited' && /17\.0.+17\.4/.test(row.finding)))
      assert.deepEqual(compatibleRows({ desktop, system: 'ios', connection: 'wireless' }), [])
    }
  })

  test(locale + ' · intersect filters without inferring physical coverage from AVD or hosted runners', () => {
    const android = { system: 'android', desktop: 'windows', connection: 'wireless', feature: 'mirror' }
    const states = filters => compatibleRows(filters).map(row => row.state)
    assert.deepEqual(states(android), ['simulated'])
    assert.deepEqual(states({ ...android, feature: 'tools' }), ['limited'])
    assert.deepEqual(states({ ...android, desktop: 'macos' }), ['untested'])
    for (const system of ['android', 'harmony', 'ios']) {
      const usb = { ...android, system, connection: 'usb', feature: 'control' }
      const physical = filters => compatibleRows(filters).filter(row => row.state === 'physical')
      assert.equal(physical(usb).some(row => row.version.includes('eed06e2d')), false)
      assert.ok(physical({ ...usb, desktop: 'macos' }).some(row => row.version.includes('eed06e2d')))
    }
  })
}
