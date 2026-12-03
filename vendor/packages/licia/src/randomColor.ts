// SPDX-License-Identifier: MIT
/* Random color generator.
 *
 * |Name   |Desc          |
 * |-------|--------------|
 * |options|Random options|
 * |return |Random color  |
 *
 * Available options:
 *
 * |Name      |Desc                             |
 * |----------|---------------------------------|
 * |count=1   |Color number                     |
 * |hue       |Hue, number between 0 and 360    |
 * |lightness |Lightness, number between 0 and 1|
 * |format=hex|Color format, hex, hsl or rgb    |
 * |seed      |Random color seed                |
 */

/* example
 * randomColor({
 *     count: 2
 * }); // -> ['#fed7f4', '#526498']
 */

/* module
 * env: all
 * since: 1.12.0
 */

import Color = require('./Color')
import defaults = require('./defaults')
import isFn = require('./isFn')
import random = require('./random')
import seedRandom = require('./seedRandom')

interface Options {
    count?: number
    hue?: number
    lightness?: number
    format?: string
    seed?: number
}

type Generator = () => number
interface RuntimeOptions extends Options {
    saturation?: number
    randomH?: Generator
    randomL?: Generator
    randomS?: Generator
}

const defaultOptions = { count: 1, format: 'hex' }

function randomColor(): string
function randomColor(options: Options): string | string[]
function randomColor(input: RuntimeOptions = {}): string | string[] {
    const options = defaults(input, defaultOptions)
    const { count } = options
    let { randomH, randomL, randomS } = options
    if (!isFn(randomH)) {
        const seed = options.seed || random(0, 100000)
        randomH = seedRandom(seed, 0, 360, false)
        randomL = seedRandom(seed + 1)
        randomS = seedRandom(seed + 2)
    }

    if (count > 1) {
        const colors: string[] = []
        for (let index = 0; index < count; index++) {
            const single = defaults({ count: 1, randomH, randomL, randomS }, options)
            colors.push(randomColor(single) as string)
        }
        return colors
    }

    const hue = options.hue || randomH()
    const lightness = options.lightness || randomL!().toFixed(2)
    const saturation = options.saturation || randomS!().toFixed(2)
    const color = new Color({
        val: [hue, Math.round(+saturation * 100), Math.round(+lightness * 100)],
        model: 'hsl',
    })

    switch (options.format) {
        case 'hsl': return color.toHsl()
        case 'rgb': return color.toRgb()
        default: return color.toHex()
    }
}

export = randomColor
