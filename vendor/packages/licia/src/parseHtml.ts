// SPDX-License-Identifier: MIT
/* Simple html parser.
 *
 * |Name   |Desc         |
 * |-------|-------------|
 * |html   |Html to parse|
 * |handler|Handlers     |
 */

/* example
 * parseHtml('<div>licia</div>', {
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
const endTag = /^<\/([-A-Za-z0-9_]+)[^>]*>/
const startTag = /^<([-A-Za-z0-9_]+)((?:\s+[-A-Za-z0-9_:@.]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^>\s]+))?)*)\s*(\/?)>/i
const rawText = arrToMap<boolean>(['script', 'style'])

// Retains the Licia callback grammar derived from John Resig's HTML parser.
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
            const closing = endTag.exec(html)
            if (closing) {
                html = html.slice(closing[0].length)
                end(lowerCase(closing[1]))
                continue
            }
            const opening = startTag.exec(html)
            if (opening) {
                html = html.slice(opening[0].length)
                const name = lowerCase(opening[1])
                const unary = !!opening[3]
                if (!unary) stack.push(name)
                if (handlers.start) handlers.start(name, readAttributes(opening[2]), unary)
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

function readAttributes(source: string): Record<string, string> {
    const attributes: Record<string, string> = {}
    const pattern = /([-A-Za-z0-9_:@.]+)(?:\s*=\s*(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)'|([^>\s]+)))?/g
    let attribute: RegExpExecArray | null
    while ((attribute = pattern.exec(source)) !== null) {
        attributes[attribute[1]] = attribute[2] || attribute[3] || attribute[4] || ''
    }
    return attributes
}

export = parseHtml
