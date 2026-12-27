// SPDX-License-Identifier: MIT

function isSymbol(val: any): val is symbol {
  return typeof val === 'symbol'
}

export = isSymbol
