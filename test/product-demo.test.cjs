// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { cues, chapters, length, player, timing, vtt } = require('./fixtures/product/timeline.cjs')
const showcase = path.join(__dirname, '../docs/scrcpy-plus/showcase')
const read = file => fs.readFileSync(path.join(showcase, file), 'utf8').replaceAll('\r\n', '\n')
const labels = chapters.map(([at, zh, en]) => [at / 10, zh, en])

function sample() {
  return {
    source: 'a'.repeat(40),
    build: 'Windows x64 · 1.0.5 dev',
    mirrors: 'e'.repeat(64),
    frames: Array.from({ length: 24 }, (_, i) => ({ at: i * 50, id: i.toString(16).padStart(64, '0') })),
    marks: cues.slice(2).map(([, name], i) => ({ name, at: i * 100 })),
    presses: Array.from({ length: 10 }, (_, i) => ({ at: i * 100, x: 100 + i, y: 50 })),
  }
}

test('film cuts follow recorded steps even if the editor runs at a different speed', () => {
  const take = sample()
  const plan = timing(take)
  assert.equal(plan.length, length)
  for (const [i, cue] of cues.entries()) {
    const frame = plan[cue[0]]
    assert.equal(frame.cue, cue)
    assert.equal(frame.chapter, chapters.findLastIndex(([at]) => cue[0] >= at))
    if (i < 2) assert.equal(frame.id, 'mirrors')
    else {
      // Last frame is held until the end. Other marked points map to every second input frame.
      assert.equal(frame.id, take.frames[i === cues.length - 1 ? 23 : (i - 2) * 2].id)
      if (i - 2 < take.presses.length) assert.equal(frame.tap.x, take.presses[i - 2].x)
    }
  }
  assert.equal(plan.at(-1).id, take.frames.at(-1).id)
  for (const group of [take.frames, take.presses, take.marks])
    for (const event of group) event.at = 123 + event.at * 4
  assert.deepEqual(timing(take), plan)
})

test('film refuses incomplete, inconsistent or untrusted capture references', () => {
  for (const change of [
    take => { take.marks.splice(2, 1) },
    take => { take.marks[2].at = take.marks[1].at },
    take => { take.frames[1].id = '../other' },
    take => { take.frames[0].at = 1 },
    take => { take.frames[3].at = 1 },
    take => { take.source = 'unknown' },
    take => { take.mirrors = '' },
    take => { take.presses[3].x = 1280 },
    take => { take.presses[3].at = NaN },
  ]) {
    const take = sample()
    change(take)
    assert.throws(() => timing(take))
  }
})

test('offline player and sidecars share a continuous bilingual transcript and five seek targets', () => {
  const template = read('watch.html')
  const json = template.match(/<script id="data" type="application\/json">([^<]+)<\/script>/)[1]
  const data = JSON.parse(json)
  assert.match(data.source, /^[0-9a-f]{40}$/)
  assert.ok(read('README.md').includes('/tree/' + data.source))
  assert.equal(data.duration, length / 10)
  assert.deepEqual(data.labels, labels)
  assert.deepEqual(data.subtitles, { zh: vtt(cues, 2), en: vtt(cues, 3), chapters: vtt(chapters, 1) })
  for (const [language, text] of Object.entries(data.subtitles)) {
    assert.equal(read(language + '.vtt'), text)
    const blocks = text.trimEnd().split('\n\n')
    assert.equal(blocks.shift(), 'WEBVTT')
    const points = language === 'chapters' ? chapters : cues
    assert.equal(blocks.length, language === 'chapters' ? 5 : 14)
    const time = stamp => Date.parse('1970-01-01T' + stamp + 'Z')
    for (const [i, block] of blocks.entries()) {
      const [range, line] = block.split('\n')
      const [start, end] = range.split(' --> ').map(time)
      assert.ok(line && end > start)
      assert.equal(start, points[i][0] * 100)
      assert.equal(end, (points[i + 1]?.[0] ?? length) * 100)
      assert.doesNotMatch(line, /https?:|[A-Z]:\\|@|[a-f0-9]{16}/i)
    }
  }
  for (const [at] of chapters) assert.ok(cues.some(c => c[0] === at))
  for (const [, file] of template.matchAll(/(?:src|poster|href)="([^"]+)"/g)) {
    assert.match(file, /^(?:cover\.png|walkthrough\.webm|(?:zh|en|chapters)\.vtt)$/)
    assert.ok(fs.statSync(path.join(showcase, file)).size)
  }
  assert.equal(player(template, data, data.subtitles), template)
  assert.throws(() => player(template + template, sample(), data.subtitles))
  assert.throws(() => player(template, { source: 'bad' }, data.subtitles))
  assert.ok(!player(template, sample(), { en: '</script><img>' }).includes('</script><img>'))
})

test('published cover and silent WebM match the timeline', () => {
  const { webmDuration } = require('./helpers/load-automation.cjs')('src/common/silentWebm.ts')
  const video = fs.readFileSync(path.join(showcase, 'walkthrough.webm'))
  const { offset, bytes } = webmDuration(length * 100)
  assert.deepEqual(video.subarray(offset, offset + bytes.length), Buffer.from(bytes))
  assert.ok(video.subarray(0, 256).includes('V_VP8'))
  const png = fs.readFileSync(path.join(showcase, 'cover.png'))
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1440, 1080])
})
