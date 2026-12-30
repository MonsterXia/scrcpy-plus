// SPDX-License-Identifier: MIT
// Runs inside an offline Chromium page, on local files just like a viewer.
module.exports = async function verifyFilm({ subtitles, source, build, duration, chapters }) {
  const video = document.querySelector('video')
  function expect(ok, label) { if (!ok) throw Error('Film check failed: ' + label) }
  const until = async (check, label) => {
    const until = performance.now() + 7000
    while (!check()) {
      if (video.error || performance.now() >= until) throw Error('Could not verify ' + label)
      await new Promise(resolve => setTimeout(resolve, 30))
    }
  }
  await until(() => video.readyState >= 1 && video.textTracks.length === 3 &&
    [...video.textTracks].every(t => t.cues?.length), 'local media and captions')
  expect(video.duration === duration && video.videoWidth === 1440 && video.videoHeight === 1080, 'video metadata')
  const embedded = JSON.parse(document.querySelector('#data').textContent)
  expect(embedded.source === source && embedded.build === build && embedded.duration === duration, 'build and duration')
  const credit = document.getElementById('source').innerText
  expect(credit.includes(source.slice(0, 8)) && credit.includes(build), 'visible build')
  const poster = new Image()
  poster.src = video.poster
  await poster.decode()
  expect(poster.naturalWidth === 1440 && poster.naturalHeight === 1080, 'cover')
  for (const [name, text] of Object.entries(subtitles))
    expect(embedded.subtitles[name] === text, name + ' track')
  for (const [index, language] of ['zh', 'en'].entries()) {
    document.getElementById(language).click()
    const cues = [...video.textTracks[index].cues]
    expect(cues.length === document.querySelectorAll('#transcript button').length, 'transcript')
    expect(cues[0].startTime === 0 && cues.at(-1).endTime === duration, 'track duration')
    for (const [i, cue] of cues.entries())
      expect(cue.text && cue.endTime > cue.startTime && (!i || cues[i - 1].endTime === cue.startTime), 'cue continuity')
    const buttons = [...document.querySelectorAll('#chapters button')]
    expect(buttons.length === chapters.length, 'chapter count')
    for (const [i, [tick, zh, en]] of chapters.entries()) {
      const start = tick / 10
      expect(video.textTracks[2].cues[i]?.startTime === start && buttons[i].innerText.includes(index ? en : zh), 'chapter')
      buttons[i].click()
      await until(() => !video.seeking && video.readyState >= 2 && video.currentTime >= start && !video.paused,
        'seek and play at ' + start)
      video.pause()
      expect(video.currentTime < start + 1 && buttons[i].hasAttribute('aria-current'), 'seek position')
      const cue = cues.find(c => c.startTime <= video.currentTime && c.endTime > video.currentTime)
      expect(cue?.text === document.querySelector('#cue').innerText, 'current subtitle')
    }
  }
  expect(document.querySelector('#error').hidden, 'no player error')
  return [...video.textTracks].map(t => t.cues.length)
}
