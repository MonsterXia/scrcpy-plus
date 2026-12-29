// SPDX-License-Identifier: MIT
// mach/machine.h reserves the high byte of a CPU subtype for capability flags.
function architecture(cpu: number, rawSubtype: number): string | undefined {
  const subtype = rawSubtype & 0x00ffffff
  switch (cpu) {
    case 12:
      return ({ 0: 'arm', 6: 'armv6', 9: 'armv7', 10: 'armv7f', 11: 'armv7s', 12: 'armv7k' })[subtype]
    case 0x0100000c:
      if (subtype === 2) return 'arm64e'
      if (subtype === 0 || subtype === 1) return 'arm64'
      return
    case 0x0200000c:
      if (subtype === 0 || subtype === 1) return 'arm64_32'
      return
    case 7:
      if (subtype === 3) return 'i386'
      return
    case 0x01000007:
      if (subtype === 8) return 'x86_64h'
      if (subtype === 3 || subtype === 4) return 'x86_64'
  }
}

function headerSize(cpu: number) {
  return cpu & 0x01000000 ? 32 : 28
}

// The load-command area can extend beyond the captured prefix. Only its
// declared bounds and the fixed mach_header fields are needed here.
function thin(bytes: Buffer, size: number) {
  if (bytes.length < 28) return
  const magic = bytes.readUInt32BE(0)
  const little = magic === 0xcefaedfe || magic === 0xcffaedfe
  if (!little && magic !== 0xfeedface && magic !== 0xfeedfacf) return
  const read = (pos: number) => little ? bytes.readUInt32LE(pos) : bytes.readUInt32BE(pos)
  const cpu = read(4)
  const header = read(0) === 0xfeedfacf ? 32 : 28
  const commands = read(16)
  const length = read(20)
  if (bytes.length < header || header !== headerSize(cpu) || ![1, 2, 6, 8].includes(read(12)) ||
      header + length > size || length % 4 || commands * 8 > length || (!commands && length)) return
  return architecture(cpu, read(8))
}

// Read the universal binary's fat_arch or fat_arch_64 table. Offsets refer
// to the full uncompressed entry, not to the prefix retained by the scanner.
export function architectures(bytes: Buffer | undefined, size: number): string[] | undefined {
  if (!bytes || bytes.length < 8 || !Number.isSafeInteger(size) || size < bytes.length) return
  const magic = bytes.readUInt32BE(0)
  const little = magic === 0xbebafeca || magic === 0xbfbafeca
  if (!little && magic !== 0xcafebabe && magic !== 0xcafebabf) {
    const name = thin(bytes, size)
    return name ? [name] : undefined
  }
  const read = (pos: number) => little ? bytes.readUInt32LE(pos) : bytes.readUInt32BE(pos)
  const wide = read(0) === 0xcafebabf
  const field = (pos: number) =>
    wide ? Number(little ? bytes.readBigUInt64LE(pos) : bytes.readBigUInt64BE(pos)) : read(pos)
  const count = read(4)
  const stride = wide ? 32 : 20
  const end = 8 + count * stride
  if (!count || count > 16 || end > bytes.length) return
  const names = new Set<string>()
  const regions: { start: number; stop: number }[] = []
  for (let pos = 8; pos < end; pos += stride) {
    const cpu = read(pos)
    const name = architecture(cpu, read(pos + 4))
    const start = field(pos + 8)
    const length = field(pos + (wide ? 16 : 12))
    const align = read(pos + (wide ? 24 : 16))
    if (!name || names.has(name) || start < end || length < headerSize(cpu) || start + length > size ||
        align > 31 || start % (2 ** align) || (wide && read(pos + 28)) ||
        regions.some(region => start < region.stop && start + length > region.start)) return
    if (start + headerSize(cpu) <= bytes.length && thin(bytes.subarray(start), length) !== name) return
    regions.push({ start, stop: start + length })
    names.add(name)
  }
  return [...names]
}
