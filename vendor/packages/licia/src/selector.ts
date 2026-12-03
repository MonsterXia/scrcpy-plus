// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.14.0
 */
import trim = require('./trim')
import each = require('./each')
import identity = require('./identity')
import map = require('./map')

declare namespace selector {
  interface IToken { type: string; value: string }
}
type Token = selector.IToken
interface Expression {
  reg: RegExp
  value(raw: string): string
  toStr(value: string): string
}

// Selector expressions adapted from Sizzle (https://github.com/jquery/sizzle).
const whitespace = '[\\x20\\t\\r\\n\\f]'
const identifier = `(?:\\\\[\\da-fA-F]{1,6}${whitespace}?|\\\\[^\\r\\n\\f]|[\\w-]|[^\0-\x7f])+`
const attributes = `\\[${whitespace}*(${identifier})(?:${whitespace}*([*^$|!~]?=)${whitespace}*(?:'((?:\\\\.|[^\\\\'])*)'|"((?:\\\\.|[^\\\\"])*)"|(${identifier}))|)${whitespace}*\\]`
const pseudos = `::?(${identifier})(?:\\((('((?:\\\\.|[^\\\\'])*)'|"((?:\\\\.|[^\\\\"])*)")|((?:\\\\.|[^\\\\()[\\]]|${attributes})*)|.*)\\)|)`
const comma = new RegExp(`^${whitespace}*,${whitespace}*`)
const combinator = new RegExp(`^${whitespace}*([>+~]|${whitespace})${whitespace}*`)
const expressions: Record<string, Expression> = {
  id: { reg: new RegExp(`^#(${identifier})`), value: raw => raw.slice(1), toStr: value => `#${value}` },
  class: { reg: new RegExp(`^\\.(${identifier})`), value: raw => raw.slice(1), toStr: value => `.${value}` },
  tag: { reg: new RegExp(`^(${identifier}|[*])`), value: identity, toStr: identity },
  attribute: { reg: new RegExp(`^${attributes}`), value: raw => raw.slice(1, -1), toStr: value => `[${value}]` },
  pseudo: { reg: new RegExp(`^${pseudos}`), value: identity, toStr: identity },
}

function parse(selector: string): Token[][] {
  let rest = trim(selector)
  const groups: Token[][] = []
  let tokens: Token[]
  let match: RegExpExecArray | null = null
  let matched = false
  while (rest) {
    if (!matched || (match = comma.exec(rest))) {
      if (match) rest = rest.slice(match[0].length)
      tokens = []
      groups.push(tokens)
    }

    matched = false
    const separator = combinator.exec(rest)
    if (separator) {
      rest = rest.slice(separator[0].length)
      tokens!.push({ value: trim(separator[0]) || ' ', type: 'combinator' })
      matched = true
    }
    // Each pass can consume several adjacent token types in this fixed order.
    each(expressions, ({ reg, value }, type) => {
      const token = reg.exec(rest)
      if (!token) return
      rest = rest.slice(token[0].length)
      const raw = trim(token[0])
      matched = !!raw
      tokens.push({ value: value(raw), type })
    })
    if (!matched) break
  }
  return groups
}

function stringify(groups: Token[][]): string {
  return map(groups, group => map(group, ({ type, value }) => {
    if (type === 'combinator') return value === ' ' ? value : ` ${value} `
    return expressions[type].toStr(value)
  }).join('')).join(', ')
}

const selector: { parse(selector: string): Token[][]; stringify(selector: Token[][]): string } = { parse, stringify }
export = selector
