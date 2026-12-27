// SPDX-License-Identifier: MIT
/* Color converter.
 *
 * ### constructor
 *
 * |Name |Desc            |
 * |-----|----------------|
 * |color|Color to convert|
 *
 * ### toRgb
 *
 * Get color rgb string format.
 *
 * ### toHex
 *
 * Get color hex string format.
 *
 * ### toHsl
 *
 * Get color hsl string format.
 *
 * ### parse
 *
 * [static] Parse color string into object containing value and model.
 *
 * |Name  |Desc                             |
 * |------|---------------------------------|
 * |color |Color string                     |
 * |return|Object containing value and model|
 */

/* example
 * Color.parse('rgb(170, 287, 204, 0.5)'); // -> {val: [170, 187, 204, 0.5], model: 'rgb'}
 * const color = new Color('#abc');
 * color.toRgb(); // -> 'rgb(170, 187, 204)'
 * color.toHsl(); // -> 'hsl(210, 25%, 73%)'
 */

/* module
 * env: all
 * callMode: legacy
 */

import Class = require('./Class')
import clamp = require('./clamp')
import hex = require('./hex')
import hslToRgb = require('./hslToRgb')
import isStr = require('./isStr')
import map = require('./map')
import rgbToHsl = require('./rgbToHsl')

declare namespace Color {
    interface IColor {
        val: number[]
        model: string
    }
}

interface Color {
    toRgb(): string
    toHex(): string
    toHsl(): string
}

const shortHex = /^#([a-f0-9]{3})$/i
const longHex = /^#([a-f0-9]{6})$/i
const integerRgb = /^rgba?\(\s*([+-]?\d+)\s*,\s*([+-]?\d+)\s*,\s*([+-]?\d+)\s*(?:,\s*([+-]?[\d.]+)\s*)?\)$/
const percentRgb = /^rgba?\(\s*([+-]?[\d.]+)%\s*,\s*([+-]?[\d.]+)%\s*,\s*([+-]?[\d.]+)%\s*(?:,\s*([+-]?[\d.]+)\s*)?\)$/
const hsl = /^hsla?\(\s*([+-]?\d*[.]?\d+)(?:deg)?\s*,\s*([+-]?[\d.]+)%\s*,\s*([+-]?[\d.]+)%\s*(?:,\s*([+-]?[\d.]+)\s*)?\)$/

function parse(colorStr: string): Color.IColor {
    const abbreviated = colorStr.match(shortHex)
    if (abbreviated) {
        const digits = abbreviated[1]
        const val = map([0, 1, 2], i => parseInt(digits[i] + digits[i], 16))
        return { val: val.concat(1), model: 'rgb' }
    }
    const full = colorStr.match(longHex)
    if (full) {
        const digits = full[1]
        const val = map([0, 2, 4], i => parseInt(digits.slice(i, i + 2), 16))
        return { val: val.concat(1), model: 'rgb' }
    }
    const integers = colorStr.match(integerRgb)
    const rgb = integers || colorStr.match(percentRgb)
    if (rgb) {
        const val = map(rgb.slice(1, 4), channel => integers
            ? parseInt(channel, 0) : Math.round(parseFloat(channel) * 2.55))
        val.push(rgb[4] ? parseFloat(rgb[4]) : 1)
        return { val, model: 'rgb' }
    }
    const hsla = colorStr.match(hsl)
    if (hsla) {
        return {
            val: [
                ((parseFloat(hsla[1]) % 360) + 360) % 360,
                clamp(parseFloat(hsla[2]), 0, 100),
                clamp(parseFloat(hsla[3]), 0, 100),
                clamp(parseFloat(hsla[4]), 0, 1),
            ],
            model: 'hsl',
        }
    }
    return { val: [0, 0, 0, 1], model: 'rgb' }
}

const Color = Class({
    initialize: function Color(this: Color.IColor, value: string | Color.IColor) {
        const color = isStr(value) ? ColorConstructor.parse(value) : value
        this.model = color.model
        this.val = color.val
    },
    toRgb(this: Color.IColor): string {
        const channels = this.model === 'hsl' ? hslToRgb(this.val) : this.val
        if (channels[3] === 1) return 'rgb(' + channels.slice(0, 3).join(', ') + ')'
        return 'rgba(' + channels.join(', ') + ')'
    },
    toHex(this: Color.IColor): string {
        const channels = this.model === 'hsl' ? hslToRgb(this.val) : this.val
        const digits = hex.encode(channels.slice(0, 3))
        const abbreviated = digits[0] === digits[1] && digits[2] === digits[3] && digits[4] === digits[5]
        return '#' + (abbreviated ? digits[0] + digits[2] + digits[4] : digits)
    },
    toHsl(this: Color.IColor): string {
        const channels: (number | string)[] = this.model === 'rgb' ? rgbToHsl(this.val) : this.val
        const opaque = channels[3] === 1
        const values = opaque ? channels.slice(0, 3) : channels
        // The original formatter writes through to the caller's array when alpha is retained.
        values[1] += '%'
        values[2] += '%'
        return (opaque ? 'hsl(' : 'hsla(') + values.join(', ') + ')'
    },
}, { parse }) as unknown as {
    new (color: string | Color.IColor): Color
    parse(colorStr: string): Color.IColor
}
const ColorConstructor = Color

export = Color
