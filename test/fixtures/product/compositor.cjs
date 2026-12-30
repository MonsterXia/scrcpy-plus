// SPDX-License-Identifier: MIT
// Runs in an isolated, offline Electron canvas. The footage stays in its
// original aspect ratio. The chapter strip, click rings and open captions
// belong to the film, never to the product window.
module.exports = function compositor({ source, build, chapters, length }) {
  const width = 1440, height = 1080
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.imageSmoothingQuality = 'high'
  const paper = '#f4fbff', teal = '#83eed6', muted = '#c0d5df'
  const background = ctx.createLinearGradient(0, 0, width, height)
  background.addColorStop(0, '#092f39')
  background.addColorStop(.55, '#102232')
  background.addColorStop(1, '#111d2c')
  const text = (s, x, y, size, color = paper, weight = 500, align = 'center') => {
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif'
    ctx.textAlign = align
    if (ctx.measureText(s).width > width - 150) throw Error('Caption too wide')
    ctx.fillText(s, x, y)
  }
  const packet = []
  let failure, shot
  const encoder = new VideoEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      packet.push({ ms: chunk.timestamp / 1000, key: chunk.type === 'key', bytes })
    },
    error(e) { failure = e.message },
  })
  encoder.configure({ codec: 'vp8', width, height, bitrate: 5_500_000, framerate: 10, latencyMode: 'quality' })
  const rect = (x, y, w, h, fill, r = 0) => {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fillStyle = fill
    ctx.fill()
  }
  const show = (w, y) => {
    const h = Math.round(w * shot.height / shot.width)
    const x = (width - w) / 2
    ctx.save()
    ctx.shadowColor = '#0006'
    ctx.shadowOffsetY = 9
    ctx.shadowBlur = 28
    rect(x, y, w, h, '#fff', 10)
    ctx.restore()
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 10)
    ctx.clip()
    ctx.drawImage(shot, x, y, w, h)
    ctx.restore()
  }
  globalThis.composite = async function ({ tick, cue, chapter, tap, image }) {
    if (failure) throw Error(failure)
    if (image) {
      shot = new Image()
      shot.src = 'data:image/png;base64,' + image
      await shot.decode()
    }
    rect(0, 0, width, height, background)
    text('Scrcpy Plus', 80, 49, 31, paper, 700, 'left')
    text(build + '    ·    ' + source + '    ·    模拟设备 / Simulated', 1360, 47, 18, muted, 500, 'right')
    if (cue[1] === 'cover') {
      text(cue[2], 720, 157, 65, paper, 700)
      text(cue[3], 720, 214, 34, teal, 600)
      show(Math.round(721 * shot.width / shot.height), 264)
      text('Android     /     HarmonyOS     /     iOS', 720, 1043, 26, muted, 600)
    } else {
      const [, zh, en] = chapters[chapter]
      text('0' + (chapter + 1) + '    ' + zh + '   /   ' + en, 546, 47, 23, teal, 600)
      if (cue[1] === 'mirrors') show(Math.round(860 * shot.width / shot.height), 82)
      else show(1280, 82)
      if (tap) {
        ctx.save()
        const t = (tick - tap.tick + 3) / 5
        ctx.globalAlpha = .95 - Math.max(0, t - .6) * 1.7
        ctx.beginPath()
        ctx.arc(80 + tap.x, 82 + tap.y, 23 + 11 * t, 0, 2 * Math.PI)
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 7
        ctx.stroke()
        ctx.strokeStyle = '#0063d8'
        ctx.lineWidth = 4
        ctx.stroke()
        ctx.restore()
      }
      text(cue[2], 720, 996, 31, paper, 600)
      text(cue[3], 720, 1038, 25, muted)
      rect(0, 1074, width * (tick + 1) / length, 6, teal)
    }
    const frame = new VideoFrame(canvas, { timestamp: tick * 100000, duration: 100000 })
    try { encoder.encode(frame, { keyFrame: tick === cue[0] }) }
    finally { frame.close() }
    if (encoder.encodeQueueSize > 18 || tick === length - 1) await encoder.flush()
    const poster = tick === 0 ? canvas.toDataURL('image/png').split(',')[1] : undefined
    if (tick === length - 1) encoder.close()
    return { packet: packet.splice(0), poster }
  }
}
