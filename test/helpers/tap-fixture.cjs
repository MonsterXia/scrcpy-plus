// SPDX-License-Identifier: MIT
const { randomUUID } = require('node:crypto')
const { PNG } = require('pngjs')

function order(width, height, y) {
  const png = new PNG({ width, height })
  png.data.fill(255)
  for (const [top, bottom, color] of [[0, 80, 0x164f55ff], [100, 110, 0x124489ff],
    [130, 138, 0xbdcad3ff], [162, 170, 0xbdcad3ff], [y, y + 64, 0x166753ff]]) {
    for (let row = top; row < bottom; row++)
      for (let col = 24; col < width - 24; col++)
        png.data.writeUInt32BE(color, (row * width + col) * 4)
  }
  return PNG.sync.write(png)
}

module.exports = function fixture(TapGroup, keys = ['android:fixture', 'harmony:fixture', 'ios:fixture'], pin) {
  const group = randomUUID(), writes = [], released = []
  const members = keys.map(key => ({ key, id: key }))
  const screens = keys.map((key, index) => ({
    key, platform: ['android', 'harmony', 'ios'][index], width: 360, height: 720,
    rotation: 0, y: 520, text: 'Continue', pixels: Buffer.from([index]), sequence: 0,
  }))
  const service = new TapGroup(({ key }) => {
    const s = screens.find(s => s.key === key)
    const current = pin?.(key)
    return s.blocked || {
      platform: s.platform,
      invalid: () => pin && !current?.() ? 'disconnected' : s.invalid,
      release: () => released.push(key),
      async layout(context) {
        if (s.onRead) await s.onRead(context)
        const { width, height, text, y, rotation, platform } = s
        const ios = platform === 'ios'
        const nodes = s.nodes ?? [{ text, y }]
        const body = ios ? JSON.stringify({
          screenWidth: width, screenHeight: height,
          elements: nodes.map(n => ({ type: n.role ?? 'Button', label: n.text,
            rect: { x: 24, y: n.y, width: width - 48, height: 64 }, enabled: n.enabled })),
        }) : (s.noRotation ? '<hierarchy>' : '<hierarchy rotation="' + rotation + '">') + nodes.map(n =>
          '<node class="' + (n.role ?? 'Button') + '" text="' + n.text + '" bounds="[24,' + n.y + '][' +
          (width - 24) + ',' + (n.y + 64) + ']" enabled="' + (n.enabled !== false) + '"/>').join('') + '</hierarchy>'
        return { artifact: { width: rotation % 2 ? height : width, height: rotation % 2 ? width : height,
          truncated: !!s.truncated, mimeType: ios ? 'application/json' : 'application/xml' }, bytes: Buffer.from(s.layoutBody ?? body) }
      },
      async capture() {
        return { frame: {
          width: s.scaledWidth || s.width, height: s.scaledHeight || s.height,
          generation: 1, sequence: ++s.sequence, frameId: randomUUID(), capturedAt: Date.now(), rotation: s.frameRotation || 0,
        }, png: s.pixels }
      },
      async tap(point, frame, c, guard) {
        if (s.before) await s.before(c)
        guard.check(s.pixels)
        guard.dispatch()
        writes.push([key, Math.round(point.x * s.width / frame.width), Math.round(point.y * s.height / frame.height)])
        await s.after?.()
        if (s.unknown) throw Error('No acknowledgment')
      },
    }
  })
  const send = (command, args = {}) => service.handle({ group, command, ...args })
  const start = () => send('start', { members })
  const preview = async (point = { x: 180, y: 550 }) => {
    const { observation } = await start()
    return send('preview', { observation, point })
  }
  const confirm = token => send('confirm', { token })
  return { screens, start, preview, confirm, members, service, writes, released, send, order }
}
