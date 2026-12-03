// SPDX-License-Identifier: MIT
/* Convert rgb to hsl.
 *
 * |Name  |Desc      |
 * |------|----------|
 * |rgb   |Rgb values|
 * |return|Hsl values|
 */

/* example
 * rgbToHsl([52, 203, 165, 0.8]); // -> [165, 59, 50, 0.8]
 */

/* module
 * env: all
 */

function rgbToHsl(rgb: number[]): number[] {
    const red = rgb[0] / 255
    const green = rgb[1] / 255
    const blue = rgb[2] / 255
    const low = Math.min(red, green, blue)
    const high = Math.max(red, green, blue)
    const lightness = (low + high) / 2

    let hue = 0
    let saturation = 0
    if (high !== low) {
        const span = high - low
        let sector: number
        if (red === high) sector = (green - blue) / span
        else if (green === high) sector = 2 + (blue - red) / span
        else sector = 4 + (red - green) / span
        hue = Math.min(sector * 60, 360)
        if (hue < 0) hue += 360
        saturation = lightness <= 0.5 ? span / (high + low) : span / (2 - high - low)
    }

    const hsl = [Math.round(hue), Math.round(saturation * 100), Math.round(lightness * 100)]
    if (rgb[3]) hsl[3] = rgb[3]
    return hsl
}

export = rgbToHsl
