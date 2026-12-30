// SPDX-License-Identifier: MIT
// Fictional phone screen for the local product photos and walkthrough. Draw
// into a detached canvas in Chromium. No photo, network, account or real app.
module.exports = function trail({ name, state, ready, zh }) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 2400
  const c = canvas.getContext('2d')
  c.scale(3, 3)
  const box = (x, y, w, h, r, color) => {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  const circle = (x, y, r, color) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
    c.fill()
  }
  const line = (path, stroke, width = 2) => {
    c.lineWidth = width
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.strokeStyle = stroke
    c.stroke(new Path2D(path))
  }
  const fill = (path, color) => {
    c.fillStyle = color
    c.fill(new Path2D(path))
  }
  const text = (value, x, y, size, color, weight = 500, align = 'left') => {
    c.fillStyle = color
    c.font = weight + ' ' + size + 'px "Segoe UI", "Microsoft YaHei", system-ui, sans-serif'
    c.textAlign = align
    if (c.measureText(value).width > (align === 'center' ? 315 : 344 - x)) throw Error('Sample text overflow')
    c.fillText(value, x, y)
  }
  const ink = '#122f33', muted = '#546c6b', teal = '#126559'
  box(0, 0, 360, 800, 0, '#f8f9f4')
  const sky = c.createLinearGradient(0, 0, 0, 248)
  sky.addColorStop(0, '#88c7e0')
  sky.addColorStop(1, '#ffdfad')
  box(0, 0, 360, 270, 0, sky)
  circle(255, 94, 40, '#ffecb7')
  fill('M0 162L40 132 50 136 135 54 165 94 181 90 266 172 282 154 322 113 360 156V268H0Z', '#789eae')
  fill('M80 108L135 54 165 94 181 90 213 121 178 103 160 108 141 91 135 112 121 87Z', '#fcf6df')
  fill('M0 136L55 144 95 138 142 165 200 151 234 125 277 177 360 133V240H0Z', '#407986')
  fill('M0 149Q84 166 142 210L229 192Q302 153 360 151V240H0Z', '#1e585d')
  box(0, 206, 360, 110, 0, '#57a8a7')
  fill('M0 206H360L270 233 170 218 140 235Z', '#428e91')
  for (const [x, y, width] of [[52,225,36],[210,211,70],[241,220,35],[250,231,60],[150,258,60],[200,277,105],[40,266,68]])
    box(x, y, width, 2.4, 1, '#d9f5dc95')
  for (const [x, y, s] of [[3,267,1.3],[33,243,1],[52,256,1.1],[77,272,.82],[88,259,.6],[103,269,.47],[359,258,1.2],[338,272,1]]) {
    c.save()
    c.translate(x, y)
    c.scale(s, s)
    fill('M-22 0L-8 -28H-18L-6 -52H-13L0 -90 13 -52H6L18 -28H8L22 0Z', '#143f42')
    c.restore()
  }
  fill('M0 229Q50 260 105 259L186 293Q287 288 360 241V310H0Z', '#143f42')
  circle(34, 37, 17, '#ffffffdc')
  line('M37 30L30 37 37 44', ink, 2.5)
  circle(326, 37, 17, '#ffffffdc')
  line('M320 30H332V45L326 41 320 45Z', ink)
  box(0, 274, 360, 542, 26, '#f8f9f4')
  box(23, 300, zh ? 88 : 120, 24, 12, '#d4ece1')
  text(zh ? '环线  ·  轻松' : 'LOOP  /  EASY', 34, 317, 13, teal, 650)
  text(name, 22, 364, 31, ink, 700)
  text(zh ? '北岭公园     ·     湖畔与林间小径' : 'North Ridge Park   ·   Lakes & forest', 23, 391, 15, muted)
  box(22, 417, 316, 86, 16, '#e9eee8')
  for (const [idx, value, label] of [[0,'6.4 km',zh ? '距离' : 'Distance'],[1,'180 m',zh ? '爬升' : 'Ascent'],[2,zh ? '2 小时' : '2 hrs',zh ? '用时' : 'Duration']]) {
    const x = 39 + idx * 102
    text(label, x, 447, 13, muted)
    text(value, x, 478, 20, ink, 650)
    if (idx < 2) box(x + 85, 438, 1, 46, 0, '#ccd8d2')
  }
  text(zh ? '路线地图' : 'Trail map', 23, 542, 19, ink, 650)
  box(22, 557, 316, 119, 15, '#dfecda')
  c.save()
  c.beginPath()
  c.roundRect(22, 557, 316, 119, 15)
  c.clip()
  for (let x = -112; x < 362; x += 11)
    line('M' + x + ' 552q90 30 65 65t65 68', '#cbddc4', 1.3)
  fill('M14 619Q80 559 146 611T305 595L351 548V530H14Z', '#a8d6e6')
  const loop = 'M67 642Q60 601 95 606L164 648Q189 660 219 640L263 608 302 616Q300 650 230 655L151 660 67 642Z'
  line(loop, '#ffffff', 8)
  line(loop, teal, 4)
  circle(67, 642, 8, teal)
  circle(67, 642, 3.5, 'white')
  c.restore()
  box(22, 702, 316, 57, 15, ready ? teal : '#ffdfad')
  const color = ready ? '#ffffff' : '#6a3818'
  text(state, 189, 737, 17, color, 650, 'center')
  const left = 169 - c.measureText(state).width / 2
  if (ready) line('M' + (left - 8) + ' 730l5 5 10 -11', color, 2.6)
  else {
    circle(left, 730, 9, color)
    line('M' + left + ' 725v5l4 2', '#ffdfad')
  }
  return canvas.toDataURL('image/png').split(',')[1]
}
