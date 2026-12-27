// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.6
 */
import defaults = require('./defaults')
import each = require('./each')

type Style = {
    comment?: string
    string?: string
    number?: string
    keyword?: string
    operator?: string
}
type Rule = { pattern: RegExp; style?: keyof Style; embeddedLanguage?: string; permits?: string[] }
type Grammar = Record<string, Rule>

const normalStyle = {
    comment: 'color:#63a35c;', string: 'color:#183691;', number: 'color:#0086b3;',
    keyword: 'color:#a71d5d;', operator: 'color:#994500;',
}

// Historical token grammar adapted from https://github.com/trentrichardson/jQuery-Litelighter.
const js: Grammar = {
    comment: { pattern: /(\/\/.*|\/\*([\s\S]*?)\*\/)/g, style: 'comment' },
    string: { pattern: /(('.*?')|(".*?"))/g, style: 'string' },
    numbers: { pattern: /(-?(\d+|\d+\.\d+|\.\d+))/g, style: 'number' },
    keywords: {
        pattern: /\b(function|for|foreach|while|if|else|elseif|switch|break|as|return|this|class|self|default|var|const|let|false|true|null|undefined)\b/gi,
        style: 'keyword',
    },
    operator: { pattern: /(\+|-|\/|\*|%|=|&lt;|&gt;|\||\?|\.)/g, style: 'operator' },
}
const grammars: Record<string, Grammar> = {
    js,
    html: {
        comment: { pattern: /(&lt;!--([\s\S]*?)--&gt;)/g, style: 'comment' },
        tag: { pattern: /(&lt;\/?\w(.|\n)*?\/?&gt;)/g, style: 'keyword', permits: ['string'] },
        string: js.string,
        css: { pattern: /(?:&lt;style.*?&gt;)([\s\S]*)?(?:&lt;\/style&gt;)/gi, embeddedLanguage: 'css' },
        script: { pattern: /(?:&lt;script.*?&gt;)([\s\S]*?)(?:&lt;\/script&gt;)/gi, embeddedLanguage: 'js' },
    },
    css: {
        comment: js.comment,
        string: js.string,
        numbers: { pattern: /((-?(\d+|\d+\.\d+|\.\d+)(%|px|em|pt|in)?)|#[0-9a-fA-F]{3}[0-9a-fA-F]{3})/g, style: 'number' },
        keywords: { pattern: /(@\w+|:?:\w+|[a-z-]+:)/g, style: 'keyword' },
    },
}

function pruneMarkers(text: string, grammar: Grammar): string {
    const open: string[] = []
    return text.replace(/___(?!subtmpl)\w+?___/g, marker => {
        const closing = marker.slice(3, 6) === 'end'
        const kind = marker.slice(closing ? 6 : 3).replace(/_/g, '')
        const parent = open[open.length - 1]
        if (closing) {
            if (kind !== parent) return ''
            open.pop()
        } else {
            if (parent !== undefined && parent !== kind) {
                const allowed = grammar[parent]?.permits
                if (!allowed || allowed.indexOf(kind) < 0) return ''
            }
            open.push(kind)
        }
        return marker
    })
}

function highlight(str: string, lang?: string, style?: {
    comment?: string
    string?: string
    number?: string
    keyword?: string
    operator?: string
}): string
function highlight(str: string, ...args: [lang?: string, style?: Style]): string {
    const [lang = 'js', style = {}] = args
    defaults(style, normalStyle)
    let output = str.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const grammar = grammars[lang]
    const nested: string[] = []
    each(grammar, (rule: Rule) => {
        const embeddedLanguage = rule.embeddedLanguage
        if (!embeddedLanguage) return
        output = output.replace(rule.pattern, (match, body) => {
            if (!body) return match
            const index = nested.length
            nested.push(highlight(body, embeddedLanguage, style))
            return match.replace(body, '___subtmpl' + index + '___')
        })
    })
    each(grammar, (rule: Rule, name: string) => {
        if (grammars[rule.embeddedLanguage as string]) return
        output = output.replace(rule.pattern, '___' + name + '___$1___end' + name + '___')
    })
    output = pruneMarkers(output, grammar)
    each(grammar, (rule: Rule, name: string) => {
        const kind = rule.style as keyof Style
        const attribute = style[kind] ? ` style="${style[kind]}"` : ''
        // Keep an actual replacement string so $ tokens in style retain their meaning.
        output = output.replace(new RegExp('___end' + name + '___', 'g'), '</span>')
            .replace(new RegExp('___' + name + '___', 'g'), `<span class="${kind}"${attribute}>`)
    })
    each(grammar, (rule: Rule) => {
        if (!rule.embeddedLanguage) return
        output = output.replace(/___subtmpl\d+___/g, token => nested[parseInt(token.slice(10, -3), 10)])
    })
    return output
}

export = highlight
