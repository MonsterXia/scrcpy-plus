// SPDX-License-Identifier: MIT
/* Easing functions adapted from http://jqueryui.com/ .
 *
 * |Name   |Desc                  |
 * |-------|----------------------|
 * |percent|Number between 0 and 1|
 * |return |Calculated number     |
 */

/* example
 * easing.linear(0.5); // -> 0.5
 * easing.inElastic(0.5, 500); // -> 0.03125
 */

/* module
 * env: all
 */

import keys = require('./keys')

type Curve = (percent: number, elasticity?: number) => number

declare const easing: {
    linear(percent: number): number
    inQuad(percent: number): number
    outQuad(percent: number): number
    inOutQuad(percent: number): number
    outInQuad(percent: number): number
    inCubic(percent: number): number
    outCubic(percent: number): number
    inQuart(percent: number): number
    outQuart(percent: number): number
    inQuint(percent: number): number
    outQuint(percent: number): number
    inExpo(percent: number): number
    outExpo(percent: number): number
    inSine(percent: number): number
    outSine(percent: number): number
    inCirc(percent: number): number
    outCirc(percent: number): number
    inElastic(percent: number, elasticity?: number): number
    outElastic(percent: number, elasticity?: number): number
    inBack(percent: number): number
    outBack(percent: number): number
    inOutBack(percent: number): number
    outInBack(percent: number): number
    inBounce(percent: number): number
    outBounce(percent: number): number
}

function elastic(t: number, elasticity?: number): number {
    if (t === 0 || t === 1) return t
    const period = 1 - Math.min(elasticity || 400, 998) / 1000
    const offset = (period / (2 * Math.PI)) * Math.asin(1)
    return -(Math.pow(2, 10 * (t - 1)) * Math.sin(((t - 1 - offset) * (2 * Math.PI)) / period))
}

function bounce(t: number): number {
    let band = 4
    let scale: number
    do {
        scale = Math.pow(2, --band)
    } while (t < (scale - 1) / 11)
    return 1 / Math.pow(4, 3 - band) - 7.5625 * Math.pow((scale * 3 - 2) / 22 - t, 2)
}

const curves: Record<string, Curve> = {
    Sine: t => 1 + Math.sin((Math.PI / 2) * t - Math.PI / 2),
    Circ: t => 1 - Math.sqrt(1 - t * t),
    Elastic: elastic,
    Back: t => t * t * (3 * t - 2),
    Bounce: bounce,
    Quad: t => Math.pow(t, 2),
    Cubic: t => Math.pow(t, 3),
    Quart: t => Math.pow(t, 4),
    Quint: t => Math.pow(t, 5),
    Expo: t => Math.pow(t, 6),
}

const api: Record<string, Curve> = { linear: t => t }
for (const name of keys(curves)) {
    const curve = curves[name]
    api['in' + name] = curve
    api['out' + name] = (t, elasticity) => 1 - curve(1 - t, elasticity)
    api['inOut' + name] = (t, elasticity) => t < 0.5
        ? curve(t * 2, elasticity) / 2 : 1 - curve(t * -2 + 2, elasticity) / 2
    api['outIn' + name] = (t, elasticity) => t < 0.5
        ? (1 - curve(1 - 2 * t, elasticity)) / 2 : (curve(t * 2 - 1, elasticity) + 1) / 2
}

export = api as unknown as typeof easing
