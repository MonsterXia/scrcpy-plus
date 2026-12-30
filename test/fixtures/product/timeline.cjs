// SPDX-License-Identifier: MIT
// Cue and cut times in tenths of a second, shared by the encoder and captions.
const cues = [
  [0, 'cover', '从三端投屏到复现问题', 'Three devices, one failed check'],
  [30, 'mirrors', '同一条步道，只有右侧的 iOS 还在等待网络。', 'Only the iOS pane on the right is still waiting for a network.'],
  [82, 'editor', '在自动化测试中选中三台样机，将并行数设为 3。', 'Select the three demo devices and run them in parallel.'],
  [122, 'script', '载入三步脚本，先检查步道名称。', 'Load three steps. First, check the trail name.'],
  [158, 'setup', '等待 2.5 秒，再检查“已离线保存”。', 'Wait 2.5 seconds, then look for “Saved offline”.'],
  [192, 'checkpoint', '在第 2 步成功后截图，点击运行。', 'Capture a checkpoint after step 2, then start the test.'],
  [224, 'running', '三台样机都通过了第一步。', 'All three devices pass the first check.'],
  [264, 'failure', '两台通过。展开的 iOS 结果显示，第 3 步没有找到预期文字。', 'Two pass. On iOS, step 3 cannot find the expected text.'],
  [317, 'comparison', '打开检查点对比。前两台已保存，iOS 仍显示“等待网络”。', 'Compare the checkpoint. The first two saved the trail. iOS is still waiting.'],
  [371, 'problem', '回到失败的那一行，点击“记录问题”。', 'Return to the failed row and choose “Record a problem”.'],
  [408, 'details', '写下实际看到的状态，打开导出预览。', 'Describe the status you saw, then open the export preview.'],
  [448, 'choose', '核对文字和操作，勾选复现所需的三步。', 'Review the text and actions, then select the three steps to reproduce.'],
  [498, 'save', '导出前，检查 JSON 中保留的固定文字。', 'Check the text constants in the JSON before exporting.'],
  [532, 'exported', '复现脚本已导出，可在相同起始页面重新运行。', 'The script is saved. Start from the same screen to replay it.'],
]
const length = 576
const chapters = [
  [0, '三端投屏', 'Mirroring'],
  [82, '运行检查', 'Run the test'],
  [264, '查看失败', 'Find the failure'],
  [317, '对比证据', 'Compare screens'],
  [371, '导出复现脚本', 'Export the script'],
]

function timing({ source, build, mirrors, frames, marks, presses }) {
  const assert = require('node:assert/strict')
  assert.match(source, /^[0-9a-f]{40}$/)
  assert.match(build, /^[a-zA-Z]+ [a-z0-9]+ · [0-9][a-zA-Z0-9.+-]* dev$/)
  assert.match(mirrors, /^[0-9a-f]{64}$/)
  assert.deepEqual(marks.map(m => m.name), cues.slice(2).map(c => c[1]))
  assert.ok(frames.length > 18 && frames.length <= 2000)
  assert.ok(presses.length >= 10 && presses.length <= 24)
  const points = marks.map(({ at }, i) => ({ at, tick: cues[i + 2][0] }))
  for (const [i, { at }] of points.entries())
    assert.ok(Number.isFinite(at) && (!i || at > points[i - 1].at))
  assert.ok(frames[0].at <= points[0].at, 'Missing first editor frame')
  for (const list of [frames, presses]) {
    for (const [i, { at }] of list.entries())
      assert.ok(Number.isFinite(at) && at >= 0 && (!i || at >= list[i - 1].at))
  }
  for (const { x, y } of presses)
    assert.ok(x >= 0 && x < 1280 && y >= 0 && y < 860)
  function time(at) {
    const i = points.findLastIndex(p => p.at <= at)
    if (i < 0) return points[0].tick
    const a = points[i], b = points[i + 1]
    return b ? Math.round(a.tick + (b.tick - a.tick) * (at - a.at) / (b.at - a.at)) : a.tick
  }
  const images = frames.map(({ at, id }) => {
    assert.match(id, /^[0-9a-f]{64}$/)
    return { tick: time(at), id }
  })
  const taps = presses.map(({ x, y, at }) => ({ x, y, tick: time(at) }))
  return Array.from({ length }, (_, t) => ({
    id: t < points[0].tick ? 'mirrors' : images.findLast(frame => frame.tick <= t).id,
    cue: cues.findLast(c => c[0] <= t),
    chapter: chapters.findLastIndex(c => c[0] <= t),
    tap: taps.find(tap => t >= tap.tick - 3 && t <= tap.tick + 2),
  }))
}

function vtt(list, index) {
  const stamp = tick => new Date(tick * 100).toISOString().slice(11, 23)
  return 'WEBVTT\n\n' + list.map((cue, i) =>
    stamp(cue[0]) + ' --> ' + stamp(list[i + 1]?.[0] ?? length) + '\n' + cue[index] + '\n').join('\n')
}

function player(template, { source, build }, subtitles) {
  if (!/^[a-f0-9]{40}$/.test(source)) throw Error('Invalid source revision')
  const labels = chapters.map(([tick, zh, en]) => [tick / 10, zh, en])
  const data = { labels, source, build, duration: length / 10, subtitles }
  const tag = '<script id="data" type="application/json">'
  const from = template.indexOf(tag), to = template.indexOf('</script>', from)
  if (from < 0 || to < 0 || template.lastIndexOf(tag) !== from) throw Error('No unique player data block')
  return template.slice(0, from + tag.length) + '\n' +
    JSON.stringify(data, null, 2).replaceAll('<', '\\u003c') + '\n  ' + template.slice(to)
}
module.exports = { timing, cues, chapters, length, vtt, player }
