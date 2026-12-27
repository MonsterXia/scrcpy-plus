// SPDX-License-Identifier: MIT
/* Convert hsl to rgb.
 *
 * |Name  |Desc      |
 * |------|----------|
 * |hsl   |Hsl values|
 * |return|Rgb values|
 */

/* example
 * hslToRgb([165, 59, 50, 0.8]); // -> [52, 203, 165, 0.8]
 */

/* module
 * env: all
 */

function hslToRgb(hsl: number[]): number[] {
    const hue = hsl[0] / 360
    const saturation = hsl[1] / 100
    const lightness = hsl[2] / 100
    const rgb: number[] = []
    if (hsl[3]) rgb[3] = hsl[3]

    if (saturation === 0) {
        const gray = Math.round(lightness * 255)
        rgb[0] = rgb[1] = rgb[2] = gray
        return rgb
    }

    const high = lightness < 0.5
        ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation
    const low = 2 * lightness - high
    for (let channel = 0; channel < 3; channel++) {
        rgb[channel] = Math.round(channelValue(hue + (1 / 3) * (1 - channel), low, high) * 255)
    }
    return rgb
}

function channelValue(hue: number, low: number, high: number): number {
    if (hue < 0) hue++
    if (hue > 1) hue--
    if (6 * hue < 1) return low + (high - low) * 6 * hue
    if (2 * hue < 1) return high
    if (3 * hue < 2) return low + (high - low) * (2 / 3 - hue) * 6
    return low
}

export = hslToRgb
