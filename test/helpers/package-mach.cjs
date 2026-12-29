// SPDX-License-Identifier: MIT
// Header only, with no load commands or executable payload.
function mach(arch = 'arm64') {
  const [cpu, subtype] = {
    arm: [12, 0], armv6: [12, 6], armv7: [12, 9], armv7s: [12, 11], armv7k: [12, 12],
    arm64: [0x0100000c, 0], arm64e: [0x0100000c, 0x80000002], arm64_32: [0x0200000c, 1],
    i386: [7, 3], x86_64: [0x01000007, 3], x86_64h: [0x01000007, 8],
  }[arch]
  const wide = !!(cpu & 0x01000000)
  const bytes = Buffer.alloc(wide ? 32 : 28)
  bytes.writeUInt32LE(wide ? 0xfeedfacf : 0xfeedface)
  bytes.writeUInt32LE(cpu, 4)
  bytes.writeUInt32LE(subtype, 8)
  bytes.writeUInt32LE(2, 12)
  return bytes
}

module.exports = { mach }
