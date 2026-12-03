// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */
import isStr = require('./isStr')
import keys = require('./keys')

const codes: Record<string, number> = {
  backspace: 8, tab: 9, enter: 13, shift: 16, ctrl: 17, alt: 18,
  'pause/break': 19, 'caps lock': 20, esc: 27, space: 32,
  'page up': 33, 'page down': 34, end: 35, home: 36,
  left: 37, up: 38, right: 39, down: 40, insert: 45, delete: 46,
  windows: 91, 'right windows': 92, 'windows menu': 93,
  'numpad *': 106, 'numpad +': 107, 'numpad -': 109, 'numpad .': 110, 'numpad /': 111,
  'num lock': 144, 'scroll lock': 145,
  ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191, '`': 192,
  '[': 219, '\\': 220, ']': 221, "'": 222,
}

for (let offset = 0; offset < 26; offset++) codes[String.fromCharCode(97 + offset)] = 65 + offset
for (let digit = 0; digit < 10; digit++) {
  codes[digit] = 48 + digit
  codes['numpad ' + digit] = 96 + digit
}
for (let number = 1; number <= 12; number++) codes['f' + number] = 111 + number

const names: Record<number, string> = {}
for (const name of keys(codes)) names[codes[name]] = name

// Preserve the original overloads even though unmapped values return undefined.
function keyCode(name: string): number
function keyCode(code: number): string
function keyCode(value: string | number): number | string | undefined {
  return isStr(value) ? codes[value] : names[value]
}

export = keyCode
