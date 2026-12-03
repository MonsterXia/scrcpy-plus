// SPDX-License-Identifier: MIT
/* Ansi colors.
 *
 * ### Available colors
 *
 * black, red, green, yellow, blue, magenta, cyan, white, gray, grey
 *
 * bgBlack, bgRed, bgGreen, bgYellow, bgBlue, bgMagenta, bgCyan, bgWhite,
 *
 * blackBright, redBright, greenBright, yellowBright, blueBright, magentaBright, cyanBright, whiteBright
 *
 * bgBlackBright, bgRedBright, bgGreenBright, bgYellowBright, bgBlueBright, bgMagentaBright, bgCyanBright, bgWhiteBright
 */

/* example
 * ansiColor.red('Warning');
 */

/* module
 * env: node
 * since: 1.4.1
 */

declare namespace ansiColor {
    type IFn = (str: string) => string
}

function style(open: number, close: number): ansiColor.IFn {
    const prefix = '\u001b[' + open + 'm'
    const suffix = '\u001b[' + close + 'm'
    return str => prefix + str + suffix
}

const ansiColor = {
    black: style(0, 0),
    red: style(31, 39),
    green: style(32, 39),
    yellow: style(33, 39),
    blue: style(34, 39),
    magenta: style(35, 39),
    cyan: style(36, 39),
    white: style(37, 39),
    gray: style(90, 39),
    grey: style(90, 39),
    bgBlack: style(40, 49),
    bgRed: style(41, 49),
    bgGreen: style(42, 49),
    bgYellow: style(43, 49),
    bgBlue: style(44, 49),
    bgMagenta: style(45, 49),
    bgCyan: style(46, 49),
    bgWhite: style(47, 49),
    blackBright: style(90, 39),
    redBright: style(91, 39),
    greenBright: style(92, 39),
    yellowBright: style(93, 39),
    blueBright: style(94, 39),
    magentaBright: style(95, 39),
    cyanBright: style(96, 39),
    whiteBright: style(97, 39),
    bgBlackBright: style(100, 49),
    bgRedBright: style(101, 49),
    bgGreenBright: style(102, 49),
    bgYellowBright: style(103, 49),
    bgBlueBright: style(104, 49),
    bgMagentaBright: style(105, 49),
    bgCyanBright: style(106, 49),
    bgWhiteBright: style(107, 49),
}

export = ansiColor
