// SPDX-License-Identifier: MIT
const BANNER_BYTES = 12
const TARGET_BYTES = 32

export default class ChannelHandShake {
  banner!: Buffer
  channelId = 0
  connectKey = ''

  deserialize(hello: Buffer): void {
    this.channelId = hello.readUInt32BE(BANNER_BYTES)
    this.banner = hello.subarray(0, BANNER_BYTES)
  }

  serialize(): Buffer {
    const reply = Buffer.alloc(this.banner.length + TARGET_BYTES)
    this.banner.copy(reply)
    reply.write(this.connectKey, this.banner.length, TARGET_BYTES, 'utf8')
    return reply
  }
}
