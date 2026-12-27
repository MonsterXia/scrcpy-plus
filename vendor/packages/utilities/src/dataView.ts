// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.47.0
 * callMode: legacy
 */

function write16(buf: Uint8Array, offset: number, val: number, le?: boolean): void {
    buf[offset] = le ? val : val >> 8
    buf[offset + 1] = le ? val >> 8 : val
}

// Read and write indexed bytes, not the backing buffer: offsets are relative
// to the supplied view and missing bytes have ordinary bitwise coercions.
const dataView = {
    getInt8(buf: Uint8Array, offset: number): number {
        return (buf[offset] << 24) >> 24
    },
    getInt16(buf: Uint8Array, offset: number, le?: boolean): number {
        const word = le ? buf[offset] | (buf[offset + 1] << 8) : (buf[offset] << 8) | buf[offset + 1]
        return (word << 16) >> 16
    },
    setInt16(buf: Uint8Array, offset: number, val: number, le?: boolean): void {
        write16(buf, offset, val, le)
    },
    getUint16(buf: Uint8Array, offset: number, le?: boolean): number {
        return le ? buf[offset] | (buf[offset + 1] << 8) : buf[offset + 1] | (buf[offset] << 8)
    },
    setUint16(buf: Uint8Array, offset: number, val: number, le?: boolean): void {
        write16(buf, offset, val, le)
    },
    getInt32(buf: Uint8Array, offset: number, le?: boolean): number {
        let word = 0
        for (let i = 0; i < 4; i++) {
            const byte = buf[i === 0 ? offset : offset + i]
            word |= byte << ((le ? i : 3 - i) * 8)
        }
        return word
    },
    setInt32(buf: Uint8Array, offset: number, val: number, le?: boolean): void {
        for (let i = 0; i < 4; i++) {
            const shift = (le ? i : 3 - i) * 8
            // On the unshifted byte, let the destination coerce val itself.
            buf[i === 0 ? offset : offset + i] = shift ? val >> shift : val
        }
    },
    getUint32(buf: Uint8Array, offset: number, le?: boolean): number {
        return this.getInt32(buf, offset, le) >>> 0
    },
    setUint32(buf: Uint8Array, offset: number, val: number, le?: boolean): void {
        this.setInt32(buf, offset, val, le)
    },
}

export = dataView
