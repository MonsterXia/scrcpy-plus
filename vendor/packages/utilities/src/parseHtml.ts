// SPDX-License-Identifier: MIT
/* Simple html parser.
 *
 * |Name   |Desc         |
 * |-------|-------------|
 * |html   |Html to parse|
 * |handler|Handlers     |
 */

/* example
 * parseHtml('<div>utilities</div>', {
 *     start: (tag, attrs, unary) => {},
 *     end: tag => {},
 *     comment: text => {},
 *     text: text => {}
 * });
 */

/* module
 * env: all
 * since: 1.6.0
 * callMode: legacy
 */

import arrToMap = require('./arrToMap')
import lowerCase = require('./lowerCase')

interface Handlers {
    start?: (tag: string, attrs: any, unary: boolean) => void
    end?: (tag: string) => void
    comment?: (text: string) => void
    text?: (text: string) => void
}

const doctype = /^<!\s*doctype(?:\s+[\w:]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^>\s]+))?)*\s*\/?>/i
const rawText = arrToMap<boolean>(['script', 'style'])

function parseHtml(html: string, handlers: Handlers): void {
    const stack: string[] = []
    while (html) {
        const open = stack[stack.length - 1]
        if (open && rawText[open]) {
            const close = new RegExp('</' + open + '[^>]*>').exec(html)
            if (close) {
                if (close.index && handlers.text) handlers.text(html.slice(0, close.index))
                html = html.slice(close.index + close[0].length)
            }
            end(open)
            if (!close) throw Error('Parse Error: ' + html)
            continue
        }

        if (html.slice(0, 4) === '<!--') {
            const close = html.indexOf('-->')
            if (close >= 0) {
                if (handlers.comment) handlers.comment(html.slice(4, close))
                html = html.slice(close + 3)
                continue
            }
        } else if (html.charAt(0) === '<') {
            const declaration = doctype.exec(html)
            if (declaration) {
                if (handlers.text) handlers.text(declaration[0])
                html = html.slice(declaration[0].length)
                continue
            }
            const tag = readTag(html)
            if (tag) {
                html = html.slice(tag.next)
                if (tag.closing) end(tag.name)
                else {
                    if (!tag.unary) stack.push(tag.name)
                    if (handlers.start) handlers.start(tag.name, tag.attrs, tag.unary)
                }
                continue
            }
        }

        const nextTag = html.indexOf('<')
        if (handlers.text) handlers.text(nextTag < 0 ? html : html.slice(0, nextTag))
        if (nextTag === 0) throw Error('Parse Error: ' + html)
        html = nextTag < 0 ? '' : html.slice(nextTag)
    }
    end()

    function end(name?: string): void {
        let index = 0
        if (name) {
            index = stack.length - 1
            while (index >= 0 && stack[index] !== name) index--
            if (index < 0) return
        }
        for (let i = stack.length - 1; i >= index; i--) {
            if (handlers.end) handlers.end(stack[i])
        }
        stack.length = index
    }
}

// Consume one complete tag before making any callbacks. A malformed tag
// leaves the original input untouched for the legacy error callback.
function readTag(source: string) {
    const closing = source.charAt(1) === '/'
    const first = closing ? 2 : 1
    let pos = first
    while (/[\w-]/.test(source.charAt(pos))) pos++
    if (pos === first) return
    const name = lowerCase(source.slice(first, pos))
    const attrs: Record<string, string> = {}
    if (closing) {
        const next = source.indexOf('>', pos) + 1
        if (next) return { name, attrs, closing, unary: false, next }
        return
    }

    function skipSpace() {
        while (/\s/.test(source.charAt(pos))) pos++
    }

    while (pos < source.length) {
        const boundary = pos
        skipSpace()
        const unary = source.slice(pos, pos + 2) === '/>'
        if (unary || source.charAt(pos) === '>') {
            return { name, attrs, closing, unary, next: pos + (unary ? 2 : 1) }
        }
        if (boundary === pos) return
        const key = pos
        while (/[\w:@.-]/.test(source.charAt(pos))) pos++
        if (key === pos) return
        const field = source.slice(key, pos)
        const afterKey = pos
        skipSpace()
        if (source.charAt(pos) !== '=') {
            attrs[field] = ''
            pos = afterKey
            continue
        }
        pos++
        skipSpace()
        const start = pos
        const quote = source.charAt(pos)
        if (quote === "'" || quote === '"') {
            const stop = source.indexOf(quote, pos + 1)
            if (stop !== -1 && /[\s/>]/.test(source.charAt(stop + 1))) {
                attrs[field] = source.slice(pos + 1, stop)
                pos = stop + 1
                continue
            }
        }
        // A slash in an unquoted value belongs to the value, even before >.
        while (pos < source.length && !/[\s>]/.test(source.charAt(pos))) pos++
        if (start === pos) return
        // The legacy tokenizer accepts escaped quotes in a single bare
        // token, and hands the quoted portion to the callback verbatim.
        let value = source.slice(start, pos)
        if (quote === '"' || quote === "'") {
            for (let i = 1; i < value.length; i++) {
                if (value.charAt(i) === '\\') i++
                else if (value.charAt(i) === quote) {
                    value = value.slice(1, i)
                    break
                }
            }
        }
        attrs[field] = value
    }
}

export = parseHtml
